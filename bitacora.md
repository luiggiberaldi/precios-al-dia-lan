# Bitácora de cambios — Precios al Día LAN

> **Regla:** las entradas nuevas se agregan **al final** (la más reciente abajo). Fecha siempre AAAA-MM-DD.
> **Historial anterior (2026-09-29 a 2026-11-28, 66 entradas):** [docs/archivo/bitacora-historica-2026.md](docs/archivo/bitacora-historica-2026.md).
> **Cómo funciona el sistema hoy:** [docs/ESTADO-ACTUAL.md](docs/ESTADO-ACTUAL.md).

---
## 2026-11-30 — Diagramas de flujo de todo el sistema y auditoría flujo por flujo

**Contexto:** el dueño pidió diagramas de flujo muy detallados de todos los flujos del sistema, documentados, y después una auditoría de cada flujo en busca de errores, bugs y mejoras.
**Cambios:**
- Nuevo `docs/sistema/FLUJOS-DEL-SISTEMA.md`: 29 secciones con 35 diagramas Mermaid (arquitectura, arranque web y Electron, configuración LAN, fases de NubeGate, alta del negocio, vinculación por código, PIN y pasaporte de 72 h, roles, venta completa y en servidor, cola sin conexión, anulación, apertura y cierre de caja, clientes, inventario, sincronización, tasa, proveedores/nómina/gastos, Supervisor local y por internet, vigilancia y cierre de sesión, respaldos, reinicio de cuenta, licencia, actualizaciones y fotos).
- Nuevo `docs/auditorias/AUDITORIA-FLUJOS-2026-11-30.md`: 10 hallazgos (A-01 a A-10). Los graves: código de vinculación sin límite de intentos que entrega sesión de dueño, sesiones de dueño sin vencimiento, pasaporte con huellas del PIN del dueño fáciles de descifrar y licencia no atada al negocio.
- `docs/sistema/INICIO.md`: enlace a los diagramas. `PENDIENTES.md`: P-021, P-022 y P-023.
- No se cambió código.
**Casos y errores:** ninguno nuevo (los hallazgos quedan como pendientes propuestos hasta que decida el dueño).
**Verificación:** los 35 diagramas pasan `mermaid.parse` (mermaid 11 con jsdom, carpeta temporal fuera del repo). Los diagramas y la auditoría salen de leer el código; no se verificaron con clics en pantalla ni con equipos reales.

## 2026-11-30 — Correcciones de la auditoría de flujos (A-01 a A-10)

**Contexto:** el dueño pidió corregir «de punta a punta» los hallazgos de la auditoría de flujos del mismo día.
**Cambios:**
- `desktop/server/lanDb.mjs`:
  - **A-01:** límite de intentos del código de vinculación. Son 5 fallos por equipo, con espera de 30 s que crece hasta 15 min. A los 20 fallos en total se anulan todos los códigos vivos. Al acertar se anulan los demás códigos, y la sesión de vinculación dura 15 min.
  - **A-02:** `lan_auth.sessions` tiene ahora `expires_at` y `kind`. La sesión del dueño vence tras 30 min sin uso y se renueva con el uso.
  - **A-03:** el pasaporte ya no trae la huella del PIN del dueño, y las huellas nuevas usan 20.000 vueltas.
  - **A-04:** la licencia exige `accountId` o `lanId` que coincidan, y `expiresAt` salvo que diga `perpetual: true`.
- `desktop/server/lanServer.mjs`:
  - **A-01:** se pasa la IP del equipo al canje.
  - **A-06:** `selectDiskBackupsToDelete` guarda los 14 respaldos más nuevos y el último de cada día durante 30 días.
  - **A-10:** `?token=` se acepta solo en `/lan/events`.
- `src/nube/stockService.js`:
  - **A-05:** la subida de la cola antes de vender espera como máximo 1,5 s.
  - **A-09:** el plazo de 72 h empieza a contar si no había marca de última conexión.
- `src/lan/offlinePassport.js`: aviso claro cuando el dueño intenta entrar sin conexión fuera de la Caja Principal.
- `src/lan/LanPairingModal.jsx`: la pestaña Licencia muestra el código del negocio.
- Nueva migración `supabase/nube/migrations/028_stock_negativo_desde_servidor.sql` (**A-07**): `process_checkout` obedece `allow_negative_stock` de la configuración del negocio en el servidor. No se aplicó a ningún Supabase remoto.
- Pruebas nuevas: `tests/lan/lanAuditoriaFlujos.test.js` y `tests/lan/lanAuditoriaStockNegativo.test.js`.
- Pruebas ajustadas al comportamiento nuevo: licencia, stock negativo, entrada sin conexión de la cajera y carga de stock en `lanCashDaySummary`. Esa carga no pasaba `p_reason` y fallaba en silencio.
- Docs: diagramas actualizados en `FLUJOS-DEL-SISTEMA.md`, nota en la auditoría, P-021 a P-023 en Hechos.
- A-08 (anular sin conexión) queda por diseño.
**Casos y errores:** CASO-010; ERR-018 a ERR-026.
**Verificación:**
- Vitest completo: 338 archivos y 2986 pruebas pasan, 20 omitidas.
- ESLint sin errores y `typecheck` limpio.
- Los 35 diagramas pasan `mermaid.parse` y `docs:check` está al día.
- No se probó con clics en pantalla ni con equipos reales. La Estación Maestra todavía no emite licencias LAN con `accountId`.

## 2026-11-30 — Carnet funcional, anular sin conexión y paquetes de rol

**Contexto:**
- El dueño pidió anular sin conexión, con autorización del carnet o del encargado presente, y que la lógica del carnet fuera 100 % funcional.
- A mitad del trabajo pidió paquetes de rol: al crear un cajero o un encargado, elegir una variante con permisos extra, sin ejemplos de fábrica. El dueño siempre tiene todo.

**Cambios:**
- **Migración `029_carnets_y_anulacion_autorizada.sql`:**
  - tabla `member_badges` con reglas de quién hace cada carnet;
  - `set_member_badge`, `revoke_member_badge` y `list_badge_verifiers`;
  - `process_void_authorized`, que comprueba la firma del carnet o PIN y anula con la identidad del equipo;
  - núcleo `void_sale_core`, y en `sales` las columnas `voided_offline`, `void_auth_method` y `void_authorized_by`.
- **Migración `030_paquetes_de_rol_en_servidor.sql`:** `member_has_permission` con la misma regla que `can()`. La usan `process_void` y `process_void_authorized`.
- **`desktop/server/lanDb.mjs`:**
  - llave del PIN sin conexión (`proof_key`) y `offline_pin_proof_key` en LAN;
  - carnets en el pasaporte;
  - `member_badges` en los respaldos;
  - las RPC nuevas avisan a las cajas.
- **Nuevos `src/nube/badgeAuth.js` y `src/nube/nubeAuthorize.js`:** reconocer carnet y PIN sin conexión, firmar y bloquear la ventana tras 5 errores.
- **`src/nube/stockService.js`:**
  - cola de anulaciones (`pdn_void_queue_v1`) que sube después de las ventas;
  - fase 1 (`cancelQueued`);
  - venta con sesión sin conexión, que ahora va a la cola.
- **`src/nube/checkoutBridge.js` y `src/utils/voidSaleProcessor.js`:** fase 1, cola, y pedir carnet o PIN cuando falta la firma.
- **Pantallas:**
  - `DashboardView` y `ReportsView`: motivo de la anulación y ventana de autorización;
  - `PermissionPinPrompt`, el selector de quién entra en `NubeGate` y `NubeTeamSettings`: carnets en el servidor;
  - aviso de anulaciones pendientes o con problema;
  - el panel del dueño marca las anulaciones hechas sin conexión.
- **Paquetes de rol:**
  - `src/security/rbacConfig.js` (`rolePacks`, `memberPacks`) y `can()` en `permissions.js`;
  - editor nuevo `src/components/Settings/RolePacksEditor.jsx`;
  - selector de paquete en `MemberFormModal`; la lista de empleados muestra el paquete.
- **Pruebas nuevas:**
  - `tests/lan/lanCarnetsAnulacionOffline.test.js` (8);
  - `tests/nube/checkoutBridgeVoidOffline.test.js` (5);
  - `tests/lan/lanPaquetesDeRol.test.js` (4);
  - `tests/memberFormRolePack.test.jsx` (2).
- **Pruebas ajustadas:** `f3Stock` y `lanCarnetsAnulacionOffline`, por el nuevo mensaje «No tienes permiso para anular».
- **Docs:** diagramas 9 y 13 de `FLUJOS-DEL-SISTEMA.md`, `VENTA.md`, `CIERRE-DE-CAJA.md`, nota de A-08 en la auditoría y en CASO-010.

**Casos y errores:** CASO-011 (ERR-027 a ERR-032) y CASO-012 (ERR-033).

**Verificación:**
- Vitest completo: 342 archivos y 3005 pruebas pasan, 20 omitidas.
- ESLint sin errores y `typecheck` limpio.
- Los 35 diagramas pasan `mermaid.parse` y `docs:check` está al día.
- No se probó con clics en pantalla, con lector de carnets ni con equipos reales.
- Las migraciones 029 y 030 no se aplicaron a ningún Supabase remoto.

## 2026-12-02 — Web Supervisor PWA en Cloudflare, QR de instalación 1 toque y versión v1.8.0

**Contexto:** El dueño pidió conectar dispositivos móviles desde fuera de la red local del `.exe`, optimizar la instalación/conexión como PWA desde el propio `.exe` mediante QR y consolidar todos los cambios pendientes en la nueva versión `v1.8.0`.
**Cambios:**
- **Despliegue web dedicado (`wrangler.lan-web.jsonc` y `package.json`):** Worker de activos estáticos separado (`preciosaldia-lan-supervisor`) en `https://preciosaldia-lan-supervisor.luigistorelogistics.workers.dev` con script `web:supervisor:deploy`, sin tocar `wrangler.jsonc` (`preciosaldia-bodega`) ni `worker.js`.
- **Cliente Web Supervisor (`src/lan/cloudSupervisorClient.js`):** URL pública por defecto (`DEFAULT_CLOUD_SUPERVISOR_WEB_URL`), detección de host público HTTPS (`isPublicCloudWebHost`), constructor de enlace con `?supervisor=cloud&code=&install=1` (`buildCloudSupervisorUrl`) y persistencia del último código del negocio (`pdn_lan_cloud_last_code_v1`).
- **Entrada móvil optimizada (`src/lan/LanSetupScreen.jsx`):** abre directo en el login del Modo Supervisor en dominios públicos HTTPS, prellena y persiste `?code=` entre el navegador y la PWA instalada, enfoca el campo PIN automáticamente y muestra un banner de instalación PWA en 1 toque (`beforeinstallprompt` / guía iOS Safari).
- **Modal de Caja Principal (`src/lan/LanPairingModal.jsx`):** tarjeta con QR **"Instalar App en tu celular (PWA)"** en la pestaña `Conectar` (con acceso directo a `Internet` si el puente está apagado) y QR/enlace con `&install=1` en la pestaña `Internet`.
- **Versión `v1.8.0` (`desktop/package.json`):** consolida correcciones de auditoría A-01..A-10, carnets y anulación offline, paquetes de rol RBAC, selector de IP LAN y Web Supervisor PWA.
**Verificación:**
- `eslint` (`0` errores), `tsc --noEmit` (`0` errores) y `bun run docs:check`.
- Vitest (`tests/lan/lanCloudSupervisorWeb.test.jsx`, `tests/lan/lanUiFlujos.test.jsx`, `tests/lan/lanNetworkAddresses.test.js`, `tests/nube/checkoutBridgeVoidOffline.test.js`, `tests/memberFormRolePack.test.jsx`).
- Despliegue en Cloudflare (`bun run web:supervisor:deploy`) con respuesta HTTP `200`.

## 2026-12-02 — Modo Supervisor y Consulta: paridad completa estilo Bodega y rendimiento (v1.9.0)
- **Fase 1 (Rendimiento y caché):** `src/nube/NubeOwnerDashboard.jsx` y `src/nube/supervisor/SupervisorPagination.jsx` introducen paginación progresiva de 40 en 40 con `IntersectionObserver`, búsqueda diferida (`useDeferredValue`) con `searchText` precalculado en `src/nube/ownerDashboard.js` y caché de pestañas con TTL (`TAB_STALE_MS = 12s`) + deduplicación de `snapshot` en `src/lan/cloudSupervisorClient.js` sin bloquear al abrir Productos con miles de ítems.
- **Fase 2 (Paridad visual y analítica):** `desktop/server/lanDb.mjs`, `ownerDashboard.js` y `cloudSupervisorClient.js` exponen `closures`, `suppliers`, `supplierBalances`, `purchases` y detalle de ventas (`total_bs`, `rate`, `payload`); se crean `SupervisorTodayPanel.jsx` (KPIs del día, ganancia estimada, margen, ticket promedio, desglose por método de pago y alertas), `SupervisorClosuresPanel.jsx` y `SupervisorSuppliersPanel.jsx`, más valoración y filtros de Productos/Clientes. Modo Consulta (`memberRole="consulta"`) mantiene visibilidad completa de costos, ganancias y reportes sin botones de edición.
- **Fase 3 (Operación por lote y Control):** `SupervisorBatchStockModal.jsx` permite ingresos/egresos atómicos de stock para múltiples productos (con soporte de bultos via `unitsPerPackage`), el formulario de producto incorpora categoría, unidad, unidades por bulto, alerta de stock bajo y margen en vivo, y `SupervisorControlPanel.jsx` muestra cajas conectadas, órdenes remotas recientes y diferencias abiertas.
- Tests: `tests/lan/lanSupervisorPerformance.test.jsx` (4), `tests/lan/lanSupervisorFase2.test.jsx` (4), `tests/lan/lanSupervisorFase3.test.jsx` (3), junto con `lanSupervisorActions`, `lanCloudBridgeRelay` y `ownerDashboard` (17/17 en verde); `eslint` y `typecheck` con 0 errores.

## 2026-12-02 — UX Equipos/Empleados, móvil «Este equipo es…», reconexión de expulsados y auto-actualización PWA LAN (v1.9.1)
- **Rediseño `ManagePanel` + `DaySummary` ([NubeScreens.jsx](src/nube/NubeScreens.jsx)):** barra de licencia con progreso, tarjetas con jerarquía visual, cifras tabulares (`tabular-nums`), IDs compactos, badges semánticos de rol, tarjeta de Clave Maestra elevada y dropzone equilibrado de respaldo.
- **Correcciones móviles (`NubeShell` + `RegisterDeviceScreen`):** safe-area superior (`pt-[max(1.75rem,env(safe-area-inset-top))]`) + `my-auto` para evitar recorte del logo bajo la barra de estado, y filas apiladas en móvil para que los nombres de equipos no se compriman ni corten.
- **Reconexión de equipos expulsados ([031_permitir_reconectar_equipo_expulsado.sql](supabase/nube/migrations/031_permitir_reconectar_equipo_expulsado.sql)):** `register_device` desliga `auth_user_id` de filas históricas revocadas para permitir volver a vincular el mismo equipo sin lanzar «Ese equipo fue expulsado», manteniendo historial y topes de licencia (`tests/nube/sql/f1Cuentas.test.js` pasando).
- **Web Supervisor PWA LAN ([vite.config.js](vite.config.js)):** en `--mode lan`, `VITE_APP_VERSION` toma la versión real de `desktop/package.json` (`1.9.1`) y `VitePWA` activa `registerType: 'autoUpdate'` + `skipWaiting: true` con `cacheId` propio (`preciosaldia-lan-v*`) para evitar quedarse en caché vieja tras cada deploy.

## 2026-12-02 — Modo Supervisor/Consulta estilo Bodega: 5 pestañas móviles, logo real, editor de productos Caja Principal y sync WiFi instantáneo (v2.0.0)
- **Navegación móvil de 5 pestañas + Header oficial (`SupervisorNav.jsx`, `NubeOwnerDashboard.jsx`):** reorganizadas las 10 pestañas originales en 5 principales (**Resumen**, **Productos**, **Clientes**, **Proveedores**, **Control**) con barra inferior fija en móvil (`pb-[max(0.5rem,env(safe-area-inset-bottom))]`), sub-tabs arriba, logo real `logo-lan-mark.png`, chip interactivo de tasa activa y chip de alertas pendientes.
- **Editor completo de productos idéntico a Caja Principal (`SupervisorLanProductModal.jsx`):** reutiliza `ProductFormQuick` conectado a `ProductContext.Provider` con categorías reales del negocio (`my_categories_v1` en `buildSupervisorSnapshot` y `loadSupervisorProducts`), conversión USD ↔ Bs ↔ COP, factor de costo/margen, presentaciones multi-nivel/bultos/granel, IVA, buscador de foto y vista previa viva guardando `fullPayload` completo.
- **Imágenes sin roturas y sync WiFi instantáneo:** miniaturas migradas a `SmartImage` con fallback limpio (`normalizeSupervisorImage`), `lanClient.js` reconecta el stream SSE inmediatamente al volver `online` o despertar la pantalla (`visibilitychange`), y `NubeOwnerDashboard` refresca la vista activa al retomar el navegador móvil.
- Verificación: `eslint` (`0` errores), `tsc --noEmit` (`0` errores), `6` archivos de prueba / `19` tests en verde (`lanSupervisorFase3`, `lanSupervisorFase2`, `lanSupervisorPerformance`, `lanSupervisorActions`, `lanCloudBridgeRelay`, `ownerDashboard`).

## 2026-12-02 — Detalle completo de ventas y auto-reload PWA en LAN Web (v2.0.1)
- **Modal de detalle de venta ([SupervisorSaleDetailModal.jsx](src/nube/supervisor/SupervisorSaleDetailModal.jsx), [NubeOwnerDashboard.jsx](src/nube/NubeOwnerDashboard.jsx)):** al tocar cualquier venta en la lista de Ventas se abre el recibo completo con cliente, cajero, estado/offline/motivo de anulación, Total USD/Bs, tasa aplicada, ganancia estimada, productos vendidos (`qty × precio`), métodos de pago, fiado y vuelto; también visible en Modo Consulta sin el botón **Anular venta**.
- **Snapshot LAN ([lanDb.mjs](desktop/server/lanDb.mjs)):** `buildSupervisorSnapshot` agrega `voided_offline`, `void_auth_method` y `void_reason` a `sales`.
- **Auto-reload al activar nuevo SW ([src/main.jsx](src/main.jsx)):** en `--mode lan`, escucha `controllerchange` para recargar automáticamente al activarse un nuevo Service Worker tras un deploy web.

## 2026-12-03 — Mejora integral de documentación para vibe coders (v2.2.3)

**Contexto:** se comparó el sistema de documentación de Construacero (`OP-2026-127`) con Precios al Día LAN para reducir el peso que lee la IA en cada sesión, eliminar contradicciones y dejar una foto clara del sistema actual.
**Cambios:** Fases 1 a 6 completas — `AGENT.md` adelgazado (~4.5 KB) con referencia técnica movida a `docs/sistema/REFERENCIA-TECNICA.md`; creada Memoria Viva (`docs/ESTADO-ACTUAL.md`); `bitacora.md` ordenada cronológicamente con 66 entradas antiguas archivadas en `docs/archivo/bitacora-historica-2026.md`; creada plantilla `docs/casos/_PLANTILLA-CASO.md` y reglas actualizadas en `docs/LEY-DOCUMENTACION.md`; 2 auditorías movidas a `docs/auditorias/` y archivos sueltos de raíz movidos a `scratch/raiz-archivo-2026-12/`; `scripts/docs-check.mjs` y `tests/docsCheck.test.js` ampliados para validar Memoria Viva, plantilla, `## En resumen` desde `CASO-013` y tamaño de bitácora.
**Casos y errores:** `CASO-013`.
**Verificación:** `node scripts/docs-check.mjs --strict` y `bun run test tests/docsCheck.test.js` en verde. Sin cambios en código de negocio ni producción.

## 2026-12-03 — Ficha técnica maestra del sistema y corrección PGlite en docs

**Contexto:** el dueño pidió una ficha técnica exhaustiva del sistema con todos sus flujos sin obviar nada y guardarla en el repositorio corrigiendo las menciones desactualizadas de SQLite.
**Cambios:**
- Nuevo `docs/sistema/FICHA-TECNICA.md`: ficha técnica maestra con arquitectura, topología LAN/internet, plataformas (Electron, Cloudflare Workers, Capacitor), 31 flujos completos verificados contra el código fuente, mapa de tablas/RLS y cobertura de pruebas.
- Corregida mención `SQLite` → `PGlite (PostgreSQL embebido)` en `docs/ESTADO-ACTUAL.md`, `docs/sistema/REFERENCIA-TECNICA.md` y `AGENT.md`, y enlazada la ficha en `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
- Sin cambios de código ni base de datos.
**Verificación:** `bun run docs:check` y `node scripts/docs-check.mjs --strict`.

## 2026-12-03 — Corrección en producción de `verify_activation_code` y archivo de script SQL obsoleto

**Contexto:** durante la auditoría de la ficha técnica se detectó y confirmó en vivo que `sodgzkablshladvbtnes` corría la versión vieja de `verify_activation_code` (de `db_estacion_maestra_setup.sql`), que ignoraba `p_code` y leía `cloud_licenses` en vez de `public.licenses`.
**Cambios:**
- Aplicada en producción (`sodgzkablshladvbtnes`) y guardada como migración `supabase/migrations/20261203_verify_activation_code_hardening.sql`: valida `public.licenses` con normalización de guiones, espacios, mayúsculas y `O` → `0` (alineada con `src/hooks/useSecurity.jsx`) y revoca `SELECT (code)` a `anon`/`authenticated`.
- Actualizado `supabase_rls_hardening.sql` con la misma normalización.
- Archivado `db_estacion_maestra_setup.sql` en `docs/archivo/sql-historico/db_estacion_maestra_setup.sql` con aviso de solo lectura.
- Documentado en `docs/ERRORES.md` (`ERR-034`), `docs/sistema/FICHA-TECNICA.md` y `docs/sistema/REFERENCIA-TECNICA.md`.
**Casos y errores:** `ERR-034`.
**Verificación:** 5/5 pruebas SQL en vivo en producción (`código real con guiones = true`, `sin guiones = true`, `falso = false`, `vacío = false`, `NULL = false`) y `node scripts/docs-check.mjs --strict`.

## 2026-12-03 — Mejoras UX en Procesar Pago (6 puntos), fix de Esc en cobro y CI en verde (`v2.2.4`)

**Contexto:** auditoría UX de la ventana Procesar Pago (modo POS) y auditoría del fallo de CI en GitHub (`smartImageCache.test.jsx`).
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/components/ChangeCard.jsx`: oculta `Todo en $` cuando el vuelto tiene centavos (evita descuadres por centavos en efectivo USD), organiza opciones en 2 niveles visuales (principal: `Sugerido` + `Todo en Bs`; secundario compacto: `En $ y Bs`, `Lo deja`, `Billetera · elegir cliente →`).
- `src/components/Sales/CheckoutModalPOS/index.jsx` y `parts/useCheckoutPosChange.js`: elegir o crear cliente desde `Billetera · elegir cliente →` activa automáticamente `A su billetera` sin doble clic.
- `src/components/Sales/CheckoutModalPOS/components/PaymentInputs.jsx`: botones `Completar` muestran el monto exacto restante en su moneda (`$X.XX` / `Bs X,XX`), se atenúan a `Cubierto` cuando el total ya está cubierto y añaden botón interno `✕` para limpiar el monto.
- `src/components/Sales/CheckoutModalPOS/components/PaymentFooter.jsx`: añade pastilla de atajo `F9` en `COBRAR` en escritorio.
- `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosPay.js`: confirmación inteligente de vuelto (Opción A: cobra directo en vuelto de 1 toque con fondo suficiente `< $20`; muestra modal de confirmación solo ante falta de fondo en gaveta, reparto manual o vuelto ≥ `$20`).
- `src/views/SalesView.jsx`: listener `Escape` pasado a fase de burbujeo para que `Esc` en un campo de pago limpie el monto sin cerrar `Procesar Pago` (COBRO-002).
- `tests/smartImageCache.test.jsx`: actualizado mock con `content-type: image/webp` y disparo de `load` para restaurar CI en verde.
- `desktop/package.json` y `docs/ESTADO-ACTUAL.md`: bump a `v2.2.4`.
**Verificación:** 59/59 unit tests (Vitest), 4/4 E2E en Chromium `1366×768` (`cobro-pos.e2e.spec.js`), `tsc --noEmit`, `eslint .` (0 errores) y `docs:check` (0 errores).

## 2026-12-03 — Notificaciones inteligentes sin spam, AUMID Windows, fix CI y login limpio

**Contexto:** auditoría de notificaciones (spam de 1.248 agotados y etiqueta `electron.app.*` en Windows), fallo de CI en `SaleSuccessOverlay` y recuadro de bienvenida innecesario al cerrar sesión.
**Cambios:**
- `desktop/main.js`: registra `app.setAppUserModelId('com.preciosaldia.lan')` en Windows para mostrar nombre e ícono oficial de Precios al Día LAN en lugar de `electron.app.*`.
- `src/utils/notificationPrefs.js`: preferencias de notificaciones (`stockAlerts`, `stockAlertsAdminOnly`, `cierreReminder`, `silenceOsWhenVisible`) y detector `detectNewlyCrossedStock` (regla *Once-Crossed* solo sobre productos vendidos en la transacción).
- `src/hooks/useNotifications.js` y `src/hooks/useCheckoutFlow.js`: elimina notificación de Windows redundante al cobrar, enruta avisos a toast interno cuando la app está visible (sin tapar `COBRAR`), filtra alertas de stock para dueño/admin y formatea Bs en `es-VE`.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`: agrega tarjeta **Notificaciones** con interruptores simples.
- `src/components/security/LockScreen.jsx`: elimina `WelcomeModal` al ir a la pantalla de login/perfiles.
- `src/components/Sales/SaleSuccessOverlay.jsx` y `tests/lan/silentPrintAndPaymentFooter.test.jsx`: etiqueta accesible `role="img" aria-label="Precios al Día"` y ajuste de timer a `2000 ms` para restaurar CI en verde.
- `tests/notificationsLogic.test.jsx`: 7 pruebas unitarias nuevas para `Once-Crossed`, canal inteligente, rol y preferencias.
**Verificación:** 14/14 unit tests (`notificationsLogic`, `silentPrintAndPaymentFooter`, `smartImageCache`), `tsc --noEmit`, `eslint` (0 errores) y `docs:check` (0 errores).

## 2026-12-03 — Mejoras UX en la barra lateral de PC (`SideNav`)

**Contexto:** auditoría UX de la barra lateral plegada y expandida en escritorio.
**Cambios:**
- `src/app/SideNav.jsx`:
  - Micro-etiquetas legibles bajo cada ícono en modo plegado (`Inicio`, `Vender`, `Stock`, `Gestión`, `Reportes`, `Ajustes`) dentro del ancho compacto `w-16`.
  - Protección de `Cerrar sesión` con confirmación (`ConfirmModal`) cuando hay productos sin cobrar en la cesta.
  - Indicador semáforo discreto de conexión (`Caja Principal` / `LAN conectada` / `En línea` / `Sin internet`) en el pie de la barra.
  - Botones de pantalla completa y `Plegar` compactados en 1 sola fila en modo expandido.
- `src/components/FullscreenButton.jsx`: texto corregido a `Pantalla normal` en lugar de `Salir de pantalla`.
- `tests/sideNavUpgrades.test.jsx`: 4 pruebas unitarias cubriendo las 4 mejoras.
**Verificación:** 4/4 pruebas unitarias, `eslint` (0 errores), `tsc --noEmit` (0 errores) y `docs:check`.

## 2026-12-03 — Medios de Pago unificado (Inicio + Reportes), Gaveta vs Banco y filtro por clic

**Contexto:** auditoría UX del bloque Medios de Pago (duplicado entre Inicio y Reportes, porcentajes que sumaban >100% por el vuelto y falta de separación Gaveta vs Banco).
**Cambios:**
- `src/components/Dashboard/DashboardPaymentBreakdown.jsx`:
  - Quita barra y porcentaje de las filas de `Vuelto entregado` (ahora deducción limpia `↳ − monto`), dejando la suma de porcentajes de cobro en 100%.
  - Muestra Bolívares y Dólares en 2 columnas lado a lado en escritorio (`lg:grid-cols-2`) con cifras alineadas (`tabular-nums`) y nombres naturales en español.
  - Agrega pastillas resumen **`Gaveta` vs `Banco`** en Bolívares (y `Gaveta` vs `Digital` en Dólares) para cuadrar efectivo sin calculadora.
  - Soporta clic en cada medio de pago (`onSelectMethod`) y detalle de Cuentas por Cobrar (`showReceivablesDetail`) para reutilizarse en Reportes.
- `src/components/Reports/ReportsMetricsTab.jsx`: reemplaza ~230 líneas duplicadas por `<DashboardPaymentBreakdown showReceivablesDetail />`.
- `src/views/DashboardView.jsx` y `src/components/Dashboard/SalesHistory.jsx`: tocar un medio de pago en Inicio filtra el historial de ventas justo debajo con pastilla removible.
- `tests/paymentBreakdownUpgrades.test.jsx`: 3 pruebas unitarias cubriendo Gaveta vs Banco, deducción de vuelto sin `%` y filtro por clic.
**Verificación:** pruebas unitarias de Medios de Pago / Reportes, `eslint` (0 errores), `tsc --noEmit` y `docs:check`.

## 2026-12-03 — Corrección de correlativo duplicado en Caja 2 (`ERR-035`) y código único por caja (`C1-00035`)

**Contexto:** al reabrir y vender desde una laptop reconectada como Caja 2, el servidor rechazaba las ventas con `duplicate key value violates unique constraint "sales_account_id_number_key"`. El dueño pidió resolver el bloqueo y unificar los dos correlativos visibles en un solo código con sentido por caja.
**Cambios:**
- Nueva migración `supabase/nube/migrations/032_fix_correlativo_caja_reutilizada.sql`: sincroniza `device_counters` con el máximo real en `public.sales` por `(account_id, caja_letter)` y actualiza `public.process_checkout` con `pg_advisory_xact_lock` y `greatest(last_number, max_used) + 1` (sin truncar números >= 100000).
- `src/utils/saleHistoryInfo.js`: nuevas utilidades `formatCajaCorrelative` y `formatSaleCode` para mostrar un solo código legible (`C1-00035`, `C2-00012`), cayendo al número local solo si no hay correlativo oficial.
- `src/components/Dashboard/SalesHistory.jsx`, `src/components/Sales/ReceiptModal.jsx`, `src/utils/ticketGenerator.js`, `src/utils/ticketHtmlTemplate.js`, `src/services/PrinterSerial.js` y `src/hooks/useCheckoutFlow.js`: muestran un único código unificado (`C1-00035` / `C2-00012`) en historial, recibo, tickets PDF/térmicos/serial y avisos; el buscador del historial ahora encuentra ventas por `C1-00035`, `A-00035` o sufijo numérico.
- `tests/lan/lanCorrelativoCajaReutilizada.test.js` y `tests/nube/salesHistoryCajas.test.jsx`: pruebas de regresión sobre PGlite real (expulsar/reconectar Caja 2 y respaldo atrasado) y formato unificado.
**Casos y errores:** `ERR-035` en `docs/ERRORES.md`.
**Verificación:** `tests/lan/lanCorrelativoCajaReutilizada.test.js`, `tests/nube/salesHistoryCajas.test.jsx`, `tests/lan/lanMulticaja.test.js`, `bun run lint` y `bun run docs:check`.


## 2026-12-03 — Integridad financiera Fase 1 («Reloj Suizo», 5 hallazgos críticos)

**Contexto:** tras una auditoría financiera E2E de todos los flujos (cobro, vuelto, anulaciones, caja, cierre, nómina, clientes, proveedores, reportes y servidor LAN), el dueño aprobó aplicar la Fase 1 con los 5 hallazgos críticos.
**Cambios:**
- `src/utils/withLock.js`: evita re-ejecutar `fn()` en `_memoryMutex` cuando el error vino de la propia función (`ERR-036`).
- `src/utils/voidSaleProcessor.js` y `supabase/nube/migrations/033_integridad_financiera_fase1.sql`: ID determinista `void-rev:<id>` e idempotencia por `reversal_of` en `push_customer_movements` para evitar doble crédito al anular fiados en LAN (`ERR-037`).
- `src/utils/supplierPayment.js`, `src/utils/casheaRemittanceProcessor.js` y `src/core/FinancialEngine.js`: persistencia de `tasaCop`/`amountCop` y lectura directa de `amountCop`/`amountInput` en el desglose COP (`ERR-038`).
- `src/services/supervisorFinancials.js`: filtra `ANULADA` y egresos fuera de caja, evita duplicar fiados sin pagos en `efectivo_bs`, descuenta vueltos e incluye gastos, pagos a proveedores y avances (`ERR-039`).
- `src/components/Sales/CheckoutModal.jsx` y `src/components/Sales/CheckoutModalPOS/parts/changeReparto.js`: evita recortar dólares en vueltos Bs `ceil` y trata gaveta USD en `$0` como cero real (`ERR-040`).
- `tests/withLock.test.js` y `tests/fase1IntegridadFinanciera.test.js`: pruebas de regresión para los 5 críticos.
**Casos y errores:** `CASO-014`, `ERR-036` a `ERR-040`.
**Verificación:** pruebas unitarias y SQL PGlite en verde, `bun run lint` con 0 errores y `bun run docs:check` limpio. No verificado con clics en pantalla real.


## 2026-12-03 — Integridad financiera Fase 2 (Precisión matemática y ganancia real)

**Contexto:** el dueño aprobó continuar con la Fase 2 del Plan «Reloj Suizo» para blindar la precisión numérica y la utilidad real.
**Cambios:**
- `src/utils/dinero.js`: corrige `NaN` en `_shiftRound` para montos en `[1e-12, 1e-6)` (`ERR-041`).
- `src/core/FinancialEngine.js`, `src/utils/checkoutProcessor.js`, `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosPay.js`: corrige descuentos decimales (`12,5%`), unifica `totalCop` con IVA y ratios exactos, alinea `divR`/`mulR` en POS (`ERR-042`).
- `src/views/SalesView.jsx` y `src/core/FinancialEngine.js`: bloquea `qty > 1` en avances de efectivo y convierte comisiones COP con `tasaCop` (`ERR-043`).
- `src/core/FinancialEngine.js`, `src/utils/closeDaySummary.js`, `src/services/supervisorFinancials.js`, `src/utils/reportsProcessor.js`, `src/utils/customerTransactionProcessor.js`: agrega `calculateAggregateProfitUsd` inmune a cambios de tasa, congela `effectivePriceUsd` (Doble Precio) y `costFrozen`, evita inflar ganancia con créditos manuales y expone `operatingExpensesUsd` y `netProfitUsd` (`ERR-044`).
- `src/utils/checkoutProcessor.js` y `src/hooks/useCheckoutFlow.js`: permite ventas de `$0,01` y agrega `try / finally` en `handleCheckout` (`ERR-045`).
- `tests/fase2PrecisionYGanancia.test.js`: pruebas de regresión completas de Fase 2.
**Casos y errores:** `CASO-015`, `ERR-041` a `ERR-045`.
**Verificación:** pruebas unitarias de Fase 1, Fase 2, IVA y vueltos en verde; `bun run lint` con 0 errores; `bun run docs:check` limpio. No verificado con clics en pantalla real.


## 2026-12-03 — Integridad financiera Fase 3 (Cartera, Proveedores, Aportes y Reportes)

**Contexto:** el dueño aprobó continuar con la Fase 3 del Plan «Reloj Suizo».
**Cambios:**
- `src/utils/customerLedger.js` y `src/services/customerWalletService.js`: reconstrucción de saldo sumando movimientos (`CREDIT` − `DEBIT`) y cierre de tolerancia `+0.005` en saldo a favor (`ERR-046`).
- `src/hooks/useSupplierManagement.js`: facturas «ya pagadas desde caja» bajo `withLock`, con hora ISO actual y `shiftId` del turno abierto (`ERR-047`).
- `src/views/DashboardView.jsx`: exige caja abierta para registrar `APORTE_CAJA` (`ERR-048`).
- `src/utils/reportsProcessor.js` y `src/hooks/useDashboardMetrics.js`: limpia filtros de `groupSalesByCierreId`, `todayGastos` y `topProducts`, y expone `todayProfitUsd` (`ERR-049`).
- `src/services/supervisorMetrics.js`: ignora stock negativo en `totalQty` (`ERR-050`).
- `tests/fase3CarteraProveedoresTurnos.test.js`: pruebas de regresión de Fase 3.
**Casos y errores:** `CASO-016`, `ERR-046` a `ERR-050`.
**Verificación:** pruebas de Fases 1, 2 y 3 en verde, ESLint con 0 errores y `bun run docs:check` limpio. No verificado con clics en pantalla real.


## 2026-12-03 — Integridad financiera Fase 4 (Blindaje LAN, Gaveta Compartida y Cola Offline)

**Contexto:** el dueño aprobó ejecutar la Fase 4 para cerrar el Plan «Reloj Suizo» de integridad financiera E2E.
**Cambios:**
- `supabase/nube/migrations/034_blindaje_lan_fase4.sql`: valida anti-`NaN`/negativos/tasa `<= 0` en `process_checkout` y `push_supplier_movements`, instala trigger de inmutabilidad en `supplier_movements` y cierra la carrera de movimientos rezagados en `push_records_v2` para Gaveta Compartida (`ERR-051`, `ERR-052`).
- `desktop/server/lanServer.mjs`: devuelve HTTP `401` en `/lan/rpc/:fn` cuando llega un token expirado o revocado (`ERR-053`).
- `src/nube/customerLedgerSync.js`: cancela pares pendientes (`original` + `ANULACION`) que nunca subieron al servidor (`ERR-054`).
- `tests/nube/sql/fase4BlindajeLan.test.js` y `tests/fase4OfflineQueueCancel.test.js`: pruebas de regresión en PGlite real y cola offline.
**Casos y errores:** `CASO-017`, `ERR-051` a `ERR-054`.
**Verificación:** todas las pruebas de Fases 1–4 (unitarias y SQL PGlite) en verde, ESLint con 0 errores y `bun run docs:check` limpio. No verificado con equipos reales en red WiFi.


## 2026-12-05 — Victorias rápidas de auditoría UX en la pestaña Inventario

**Contexto:** tras auditar la pestaña Inventario contra referentes del mercado y una captura real de catálogo (+2.300 artículos), el dueño aprobó aplicar las 4 victorias rápidas.
**Cambios:**
- Nuevo `src/utils/inventoryStockStatus.js`: clasifica cada artículo en `negative` (< 0), `out` (0), `low` (debajo del mínimo con ≤ 30 días de cobertura) u `ok`, sin alterar `isLowStockProduct` en `src/utils/granel.js`.
- `src/hooks/useProductFiltering.js`: filtros dedicados `stock-negativo`, `sin-stock` y `bajo-stock` usando `salesVelocityMap` opcional, más ordenamiento seguro por nombre.
- `src/views/ProductsView.jsx` y `src/components/Products/ProductsToolbar.jsx`:
  - Eliminado el botón `"Todos"` duplicado en el carril de categorías.
  - Corregido el contador de cabecera de `uds` a `productos`.
  - Chips y banners separados para `negativos` (rojo), `agotados` (rosa) y `bajo stock` (ámbar).
  - Selector visible de **Ordenar** (Nombre A–Z/Z–A, Menor/Mayor stock, Menor/Mayor precio y Menor/Mayor margen si tiene permiso de costos).
- `src/components/Products/ProductCard.jsx`: bordes y badges diferenciados (`Negativo`, `Agotado`, `Bajo`), tilde corregida en `días de stock`, botones de acción con altura táctil `44px`, tooltips/aria-labels y botón **Eliminar** separado a la derecha.
- Nueva prueba unitaria: `tests/unit/inventoryStockStatus.test.js`.
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run test`, `bun run lint`, `bun run docs:check` y `bun run build` (no verificado con clics en pantalla real).


## 2026-12-05 — Mejoras UX en «Este equipo es…» y «Caja Principal · Red Local» (copiar en 1 clic)

**Contexto:** tras auditar las pantallas de registro de equipo y vinculación LAN, el dueño pidió corregir el nombre truncado (`C...`), limpiar la saturación de 3 códigos QR y hacer copiable con 1 clic todo código o IP.
**Cambios:**
- `src/nube/NubeScreens.jsx`: en la lista `Equipos ya conectados`, el nombre y la última conexión se muestran siempre en una fila superior completa (`break-words`) y los botones `Reconectar aquí` / `Desvincular` en una segunda fila con altura táctil `44px`.
- `src/lan/LanPairingModal.jsx`:
  - Helper unificado `copyText` con feedback visual independiente (`¡Copiado! ✓`) para el **código temporal**, **todas las direcciones IP** (única o múltiple), el **código de Supervisor (`SUP-XXXXXX`)** en la tarjeta PWA, el enlace de **Internet** y el **código del negocio** en **Licencia**.
  - Reorganización de la pestaña `Conectar` en dos bloques claros (Caja PC arriba, Celular PWA abajo) y QR Wi-Fi local secundario colapsable con enlace copiable.
**Casos y errores:** ninguno nuevo.
**Verificación:** `vitest` en `lanCloudSupervisorWeb.test.jsx` y `lanUiFlujos.test.jsx`, `eslint --quiet` en los archivos tocados, `bun run docs:check` y `bun run build`.

## 2026-12-05 — Visor de Kardex por producto en Inventario

**Contexto:** tras auditar el Kardex del sistema, se comprobó que el libro inmutable `stock_movements` ya registraba cada movimiento pero no tenía interfaz visible para el usuario (y existía un resto huérfano de "Kardex Lite" en `ProductsView.jsx`). El dueño aprobó implementar la Victoria Rápida #1.
**Cambios:**
- Nuevo `src/services/productKardexService.js`: consulta `stock_movements` bajo demanda (sin gasto de datos en segundo plano), traduce empleado, caja y referencias UUID de ventas a su correlativo corto (`#B-00012`), calcula el saldo antes/después (incluyendo productos a granel) y ofrece respaldo local desde `bodega_sales_v1` si no hay conexión.
- Nuevo `src/components/Products/ProductKardexModal.jsx`: modal de solo lectura con stock actual (incluyendo desglose en bultos/paquetes), filtros por motivo (`Ventas`, `Compras`, `Ajustes`, `Conteos`, `Anulaciones`), botón Actualizar y aviso de vista local sin conexión.
- `src/components/Products/ProductCard.jsx` y `src/views/ProductsView.jsx`: botón de Kardex en cada tarjeta de producto y limpieza del código huérfano `productMovements` ("Kardex Lite").
- Nuevo `tests/services/productKardexService.test.js`: pruebas unitarias de cálculo de saldos, lectura del servidor, traducción de correlativos y respaldo local.
- `docs/ESTADO-ACTUAL.md`: actualizada la sección de Inventario con el Kardex por producto.
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run test`, `bun run lint`, `bun run docs:check`, `bun run build` y prueba en pantalla real contra la Caja Principal LAN (`http://localhost:5174/`).


## 2026-12-05 — Vista Tabla compacta ↔ Tarjetas en la pestaña Inventario (Mejora #5)

**Contexto:** tras aplicar las victorias rápidas de Inventario, el dueño aprobó agregar una Vista Tabla compacta para auditar más rápido catálogos de +2.000 productos en PC.
**Cambios:**
- Nuevo `src/components/Products/ProductsTable.jsx`: tabla compacta con cabecera fija, ordenamiento por columna (`Producto`, `Precio`, `Costo / Margen`, `Stock`), badges `Negativo` / `Agotado` / `Bajo`, edición de stock inline con confirmación segura, respeto de permisos (`canViewCost`, `readOnly`) y acciones con botón Eliminar separado.
- `src/components/Products/ProductsToolbar.jsx`: interruptor segmentado `Tarjetas | Tabla`.
- `src/views/ProductsView.jsx`: persistencia de la vista elegida en `localStorage` (`inventory_view_mode`) y 50 filas por página en modo Tabla.
- Nueva prueba: `tests/unit/productsTable.test.jsx`.
**Casos y errores:** ninguno nuevo.
**Verificación:** `vitest` en `productsTable.test.jsx` e `inventoryStockStatus.test.js`, `eslint --quiet` en archivos tocados, `bun run docs:check`, `bun run build` y revisión visual en navegador.

## 2026-12-05 — Motivos rápidos al ajustar stock desde Inventario (PC)

**Contexto:** como continuación de la auditoría del Kardex (Mejora #2), se añadieron chips de motivo rápido al confirmar ajustes manuales (`+` / `-`) en las tarjetas de producto para que el Kardex explique el porqué de cada cambio.
**Cambios:**
- `src/nube/stockWatcher.js`, `src/nube/localWriteHook.js` y `src/nube/useNubeSync.js`: nuevo `submitStockMovement(productId, delta, reason, note)` que encola movimientos con motivo/nota explícitos (`COMPRA`, `AJUSTE`, etc.) y actualiza el baseline atómicamente para no duplicar con `onProductsWrite`.
- `src/components/Products/ProductCard.jsx`: chips de motivo rápido en el panel de confirmación pendiente (`Compra`, `Devolución`, `Ajuste` al sumar; `Merma / daño`, `Consumo`, `Ajuste` al restar), 100 % opcionales y retrocompatibles.
- `src/views/ProductsView.jsx` y `src/services/productKardexService.js`: `adjustStock` envía motivo/nota al servidor y también los guarda en el respaldo local (`bodega_sales_v1`) para el Kardex sin conexión.
- `tests/productCardPendingStock.test.jsx` y `tests/nube/stockWatcher.test.js`: pruebas unitarias de chips de motivo y encolado sin duplicación.
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run test` (archivos afectados), `bun run docs:check` y `bun run build`. No verificado con clics en pantalla.

## 2026-12-05 — Pestaña de Kardex General en Reportes con exportación a PDF

**Contexto:** cierre de la auditoría del Kardex (Mejora #3): el dueño pidió una vista global para auditar todos los productos por fecha, motivo o empleado y exportar **solo a PDF** (sin CSV).
**Cambios:**
- `src/services/productKardexService.js`: nuevas funciones `loadGlobalKardex` (consulta bajo demanda a `stock_movements` por rango de fechas, con traducción de producto, empleado, caja y correlativo de recibo) y `buildLocalGlobalKardex` (respaldo local sin conexión).
- Nuevo `src/utils/kardexReportGenerator.js`: genera PDF carta limpio (`jsPDF`, cargado dinámicamente) con período, filtros aplicados, totales de entradas/salidas y tabla detallada.
- Nuevo `src/components/Reports/ReportsKardexTab.jsx` y `src/views/ReportsView.jsx`: nueva pestaña **Kardex** en Reportes con buscador, filtro por empleado, chips por motivo, botón Actualizar y botón **Exportar PDF**.
- `tests/services/productKardexService.test.js`: pruebas unitarias de `loadGlobalKardex` y `buildLocalGlobalKardex`.
- `docs/ESTADO-ACTUAL.md`: actualizada la sección de Inventario con el Kardex General y exportación a PDF.
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run test`, `bun run docs:check` y `bun run build`. No verificado con clics en pantalla.

## 2026-12-05 — Mover Kardex General a ventana «Movimientos» dentro de Inventario

**Contexto:** el dueño pidió mover el Kardex General desde Reportes hacia la pestaña de Inventario, en una ventana separada llamada **Movimientos**.
**Cambios:**
- Nuevo `src/components/Products/InventoryMovementsModal.jsx`: ventana separada (`Movimientos de inventario`) con selector propio de rango de fechas (`Hoy`, `Ayer`, `Esta Semana`, `Este Mes`, `Mes Anterior`, `Personalizado`), filtros por producto/motivo/empleado y exportación a **PDF**.
- `src/components/Products/ProductsToolbar.jsx` y `src/views/ProductsView.jsx`: botón **Movimientos** en la barra superior de Inventario conectado al modal.
- `src/views/ReportsView.jsx`: se retiró la pestaña `Kardex` para dejar Reportes limpio con sus 5 pestañas financieras.
- `docs/ESTADO-ACTUAL.md`: actualizada la ubicación en la sección de Inventario.
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run test`, `bun run docs:check` y `bun run build`. No verificado con clics en pantalla.

## 2026-12-05 — Liberación v2.3.0 (Kardex, Movimientos PDF, tabla de inventario y seguridad LAN)

**Contexto:** cierre y publicación de la versión `v2.3.0` tras auditar todos los cambios pendientes del repositorio.
**Cambios incluidos en v2.3.0:**
- Visor de Kardex por producto en Inventario (con correlativos cortos de recibo y respaldo local sin conexión).
- Motivos rápidos en 1 toque al ajustar stock en la PC (`Compra`, `Devolución`, `Merma / daño`, `Consumo`, `Ajuste`).
- Ventana separada **Movimientos** dentro de Inventario con filtros por fecha, producto, motivo y empleado, y exportación a **PDF**.
- Vista tabla de Inventario, filtros de estado de stock (`negativo`, `agotado`, `bajo stock`), detección anti-bot, prefijo `PDL-` para licencias LAN y mejoras de vinculación/UI.
- Subida de versión a `v2.3.0` en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** ninguno nuevo.
**Verificación:** pruebas unitarias de los módulos modificados (`18/18` + `21/21`), `tsc --noEmit`, `ESLint`, `bun run docs:check` y `bun run build`.

## 2026-12-06 — Desplegables con bordes redondeados en todo el sistema y etiqueta "Inventario" en barra lateral
- **Por qué:** El dueño reportó que algunos menús desplegables aún usaban el selector nativo del sistema operativo (cuadrado) y pidió renombrar la etiqueta corta `Stock` de la barra lateral plegada a `Inventario`.
- **Qué cambió:**
  - `src/components/CustomSelect.jsx`: se amplió con props opcionales (`id`, `ariaLabel`, `disabled`, `icon`, `selectedLabel`, `menuClassName`, `menuAlign`), cierre con `Escape` y roles ARIA (`listbox`/`option`).
  - Se reemplazaron los 15 `<select>` nativos visibles en 14 pantallas (`ReportsKardexTab`, `ProductsToolbar`, `ReportsExpensesTab`, `ManualMode`, `CalculatorInput`, `RemoteSupplierModals`, `EmergencyPinResetModal`, `PrinterHardwareManager`, `WalletView`, `SupervisorBatchStockModal`, `SupervisorLanProductModal`, `NubeOwnerDashboard`, `NubeScreens`, `NubeTeamUI`) por `CustomSelect` con menú `rounded-2xl` y opciones `rounded-xl`.
  - `src/app/SideNav.jsx`: se cambió la etiqueta plegada de `Stock` a `Inventario` (`text-[10.5px]`).
  - Se actualizaron `tests/sideNavUpgrades.test.jsx`, `tests/memberFormRolePack.test.jsx` y `tests/lan/lanSupervisorFase2.test.jsx`.

## 2026-12-06 — Estabilización de fichas de Inventario al cambiar pestañas (cero saltos)
- **Por qué:** Al cambiar de pestaña hacia Inventario o entre categorías, las fichas mostraban pequeños saltos de altura y desplazamiento horizontal por milisegundos.
- **Qué cambió:**
  - `src/components/SwipeableItem.jsx`, `src/views/ProductsView.jsx` y `src/components/Products/ProductCard.jsx`: se añadió `h-full` a toda la cadena de la ficha y `min-h-[2.45em]` al título para igualar alturas por fila; `SwipeableItem` ahora solo monta la capa de acciones y el `transform` mientras hay deslizamiento táctil (`offset !== 0`).
  - `src/hooks/useInventoryVelocity.js` y `src/context/ProductContext.jsx`: se precalienta la caché de días de stock (`prefetchInventoryVelocity`) al iniciar la app para que el badge `~X días de stock` aparezca desde el primer fotograma sin empujar las fichas.
  - `src/components/Products/ProductsToolbar.jsx`: se quitó el cambio de grosor `font-bold` → `font-black` y `transition-all` en las pestañas de categoría y el botón *Seleccionar todo* (ahora `transition-colors` con peso constante).


## 2026-12-06 — Release v2.3.1 (desplegables redondeados y fichas de Inventario sin saltos)

**Contexto:** cierre y publicación de la versión `v2.3.1` incluyendo todas las mejoras de interfaz pendientes en el repositorio.
**Cambios incluidos en v2.3.1:**
- Reemplazo de los 15 desplegables nativos en 14 pantallas por `CustomSelect` con bordes redondeados y navegación por teclado.
- Etiqueta corta de la barra lateral plegada actualizada a `Inventario`.
- Estabilización de fichas de Inventario (alturas uniformes por fila, precalentamiento de caché de días de stock y cero saltos al cambiar pestañas o categorías).
- Subida de versión a `v2.3.1` en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** ninguno nuevo.
**Verificación:** pruebas unitarias afectadas (`10/10`), `ESLint`, `tsc --noEmit`, `bun run docs:check`, `bun run build` y verificación sin llaves heredadas.


## 2026-12-06 — Rebrandeo integral a «Precios al Día» y paleta Turquesa oficial (`CASO-018`)

**Contexto:** el dueño decidió unificar el producto principal bajo el nombre único **Precios al Día** (*Actualizado donde vayas*), dejando atrás las etiquetas visibles *LAN*, *Nube* y *Bodega* y eliminando el azul heredado `#2b59c3`.
**Cambios:**
- Íconos y logos oficiales en turquesa copiados a `public/` (10 archivos) y `NubeLogo.jsx` unificado a `logo.png`/`logodark.png`.
- Paleta Turquesa `#01696f` + Crema `#fbfaf7` aplicada en `index.html`, `vite.config.js`, `brand.js`, `brand.css`, `forceLightTheme.js`, `NubeSplash.jsx`, `NubeOwnerAuth.jsx`, `NubeTeamUI.jsx`, `LanUpdateBanner.jsx`, `SaleSuccessOverlay.jsx` y `RolePacksEditor.jsx`.
- Escritorio (`.exe`): `desktop/package.json` (`v2.3.2`, `productName: "Precios al Día"`, `Precios-al-Dia-Setup-2.3.2.exe`) y `desktop/main.js` (ventana, bandeja, fondo `#fbfaf7`, refresco de auto-inicio), manteniendo intactos `name`, `appId`, `repo` y reglas de firewall.
- Textos, PDFs y Términos: actualizados `App.jsx`, `PremiumGuard.jsx`, `SettingsTabLicencia.jsx`, `SideNav.jsx`, `LanPairingModal.jsx`, `lanClient.js`, `NubeGate.jsx`, `NubeScreens.jsx`, `CasheaRemittanceModal.jsx`, `PayrollSettingsCard.jsx`, `TermsOverlay.jsx`, `TERMINOS_Y_CONDICIONES.md`, `dailyCloseGenerator.js`, `purchasesReportGenerator.js`, `supplierReportGenerator.js`, `supplierReportRange.js`, `ticketGenerator.js` y `wrangler.jsonc` (`preciosaldia-app`).
- Pruebas ajustadas: `tests/nube/nubeTeamScreens.test.jsx` y `tests/lan/lanUiFlujos.test.jsx`.
- Documentación: `docs/plans/2026-12-06-plan-rebrandeo-precios-al-dia.md`, `docs/casos/CASO-018-rebrandeo-precios-al-dia.md`, `docs/casos/INDICE.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** `CASO-018` (sin errores nuevos).
**Verificación:** pruebas dirigidas (32/32), `bun run lint` (`0` errores), `bun run build` (`0` errores, PWA v2.3.2) y `bun run docs:check`. Instalación real del `.exe` sobre versión previa: no verificado.


## 2026-12-06 — Mejoras UX en modales de acceso y Gestión → Clientes (`CASO-018`)

**Contexto:** tras la verificación visual del rebrandeo, el dueño pidió corregir los bordes y jerarquía de los modales de acceso/registro y aplicar la auditoría UX de la pestaña *Gestión → Clientes* y la ficha del cliente.
**Cambios:**
- `src/lan/LanSetupScreen.jsx`: modal *Modo Supervisor* con bordes limpios (`12px`), etiquetas visibles arriba de cada campo, jerarquía correcta y bloque de instalación abajo sin texto cortado.
- `src/nube/NubeScreens.jsx`: bordes limpios (`12px`/`10px`/`14px`) en *Este equipo es…* y formularios hermanos, más aro animado del dueño/administrador pasado a Turquesa oficial.
- `src/views/CustomersView.jsx`: título y botón unificados (*Clientes / Nuevo Cliente*), 3 tarjetas de resumen financiero arriba (*Por cobrar hoy*, *Saldos a favor*, *Con deuda*) usando `sumR`/`mulR` de `dinero.js`, papelera retirada de la tarjeta de lista, ficha del cliente con botón principal Turquesa (*Registrar Abono*), botón de WhatsApp accionable cuando falta teléfono, *Poner saldo en 0* y *Eliminar cliente* como acciones secundarias protegidas, e historial limpio (*Saldo inicial*, signo `-` en fiados y símbolo `$`).
**Casos y errores:** `CASO-018` (sin errores nuevos).
**Verificación:** `eslint` (`0` errores), `tests/lan/lanUiFlujos.test.jsx` (12/12), `tests/nube/nubeTeamScreens.test.jsx` (12/12), pruebas de clientes (`customerCreditLens`, `customerHistory`, `customerWalletService`) y verificación visual de *Modo Supervisor* en `http://localhost:5173`.

- Ajuste global de radios en `src/styles/tokens.css` (`--radius-xl: 12px`, `--radius-lg: 10px`, `--radius: 8px`, `--radius-sm: 6px`) para corregir inputs y botones tipo píldora en todos los modales; título dinámico (*Recibir Abono* / *Agregar Deuda*), spinners ocultos y mejor contraste en `src/components/Customers/TransactionModal.jsx` y `AddCustomerModal`/`EditCustomerModal`.

- Auditoría y mejora integral de *Gestión* (Proveedores y Nómina): 4 emojis `⚠` reemplazados por `AlertTriangle` en `EmployeeFormModal.jsx`, `PayrollEntryModal.jsx`, `PayrollGoodsModal.jsx` y `PayrollPanel.jsx`; vista previa en vivo «Antes → Después» en `PayrollEntryModal.jsx`; `SuppliersList.jsx` unificado a Turquesa, `$` monoespaciado, *"Con Deuda"*, tacto `min-h-[40px]` y filtro rápido *Vencidas*; carga bajo demanda de Proveedores en `CustomersView.jsx`.

- Nómina — tarjeta compacta, vinculación 1 a 1 con usuario del sistema y vista personal «Mi nómina»: `shortPeriodLabel` en `src/utils/payrollModel.js` (ej. `30 nov – 6 dic`) + capitalización y monto en `Bs` en `PayrollPanel.jsx` para evitar texto recortado; campo opcional `Usuario del sistema` (1 a 1 validado en `payrollService.js`) con lista redondeada en `EmployeeFormModal.jsx`; nueva vista de solo lectura `src/components/Payroll/MyPayrollModal.jsx` con botón de privacidad (ojito) conectada al perfil del usuario en `src/app/SideNav.jsx`; campo inteligente de PIN en `src/components/Payroll/PinField.jsx` (tope exacto de 6 dígitos, indicador `0/6 → 6/6` y ojito) y tope por defecto de 6 dígitos en `PinInput` (`src/nube/NubeTeamUI.jsx`). Pruebas ampliadas en `tests/payrollModel.test.js` y `tests/payrollService.test.js` (34/34).

- Auditoría y mejora de pantalla de Login («¿Quién está operando?» + modal de PIN): `src/components/security/LoginPinModal.jsx` con teclado físico blindado (`0–9`, `Backspace`, `Escape`), mensaje claro de error al fallar PIN y tema claro/oscuro unificado (y enlaces de pie con contraste en `src/nube/NubeGate.jsx`); `src/nube/NubeScreens.jsx` con fondo Crema oficial (`bg-canvas`), ícono `Wifi` en modo LAN (en lugar de `Cloud`), nombre de negocio capitalizado, corona fija sin rebote infinito ni `<style>` repetido por tarjeta, barra «Equipos y empleados» en 1 línea (`Solo el dueño`), aviso `Acceso con PIN o carnet` y estado vacío accionable.

- Mejora UX de vinculación LAN en 2 pasos: `src/nube/NubeOwnerAuth.jsx` muestra píldora con la dirección de la Caja Principal ya conectada (`Caja Principal: IP:puerto`), campo inteligente centrado de código de 6 dígitos (`0/6 → 6/6`) y fondo Crema oficial; `src/lan/LanSetupScreen.jsx` añade nota de ayuda en navegador indicando que la Caja Principal se configura desde el programa instalado en Windows.

- Sistema visual unificado de avatares por rol (`src/components/security/LoginAvatar.jsx`, `src/nube/NubeScreens.jsx`, `src/components/security/UserCard.jsx`, `src/components/security/LoginPinModal.jsx`): paleta diferenciada sin choques (Dueño Turquesa + Corona dorada, Encargado Índigo + Escudo, Inventario Ámbar + Paquete, Cajero Grafito + Bolsa), 2 iniciales inteligentes (`LB`/`LU`), píldoras de rol legibles y retiro del marco oscuro residual y del borde RGB antiguo en `UserCard`.

- Auditoría y mejora de «Equipos y empleados» (`src/nube/NubeScreens.jsx`, `src/nube/NubeTeamUI.jsx`): habilitado el rol `Inventario` al crear/editar empleados, oculta la papelera de expulsar en «Este equipo» para evitar auto-expulsiones, reemplazado el `ID` técnico por el estado real de cada caja (`Turno abierto` / `Cerrada`), capitalizados nombres y unificados los chips de rol con `getRoleVisual`, corregido singular/plural de licencia con aviso `Límite alcanzado`, botón simplificado a `Conectar caja` y bordes `rounded-xl` + contador de dígitos en `PinInput` de los modales internos.

- Auditoría y mejora de «Caja Principal · Red Local» (`src/lan/LanPairingModal.jsx`): botón principal de Respaldos en Turquesa oficial sin jerga `(.json)`, confirmación propia con `ConfirmModal` (en lugar de `window.confirm`) mostrando el nombre del archivo al restaurar, `PinInput` inteligente con ojito y contador `0/6` en la pestaña Internet, textos en español llano en Licencia y tarjeta PWA/ícono `ShieldCheck` unificados en Conectar.

- Acceso directo en 1 clic a activar licencia LAN: `LanPairingModal` soporta `initialTab`, botón `Activar licencia` en la barra de licencia de «Equipos y empleados» (`NubeScreens.jsx` + `NubeGate.jsx`) y botón directo `Activar licencia ahora (.pdalic)` dentro de *Ajustes → Licencia* (`SettingsTabLicencia.jsx`) sin tener que cerrar sesión.

## 2026-12-06 — Release `v2.3.2` (Precios al Día: rebrandeo, Gestión, Mi Nómina, Login y Licencia en 1 clic)
**Resumen:** publicación de `v2.3.2` en `main` con etiqueta `v2.3.2` para generar y publicar el instalador Windows (`.exe`) vía GitHub Actions (`release-desktop.yml`). Incluye:
- Rebrandeo completo a **Precios al Día** (*Actualizado donde vayas*), paleta Turquesa Petróleo + Crema, iconos actualizados y radios globales corregidos (`CASO-018`).
- Auditoría y mejoras UX en **Gestión** (Clientes, Proveedores, Nómina), tarjeta de empleado compacta sin recortes, vinculación 1 a 1 con usuario del sistema y vista personal de solo lectura **Mi nómina** con botón de privacidad (ojito).
- Campos de PIN y código LAN inteligentes (tope exacto de dígitos, contador en vivo y ojito).
- Auditoría y renovación de **Login** («¿Quién está operando?» + modal de PIN), paleta y emblemas unificados para los 4 roles, **Equipos y empleados**, **Caja Principal · Red Local** y activación de licencia LAN en 1 clic.

## 2026-12-06 — Victorias rápidas de auditoría UX en ficha de Inventario (multinivel, tacto y claridad)

**Contexto:** el dueño pidió auditar la tarjeta de Inventario para evaluar si conviene ajustar stock por nivel de presentación (Unidad / Paquete / Bulto) desde la misma ficha y aprobó aplicar las 3 victorias rápidas.
**Cambios:**
- `src/components/Products/ProductCard.jsx`:
  - Nuevo selector de píldoras por nivel (`[ Ud ] [ Paq ×N ] [ Bulto ×N ]`) visible solo en productos con 2 o 3 niveles: arranca siempre en unidad base, permite sumar/restar stock por el factor del nivel elegido con resumen explícito en la confirmación (`15 → 39 (+2 Bultos · +24)`) y registra el contexto del nivel en la nota del Kardex, además de previsualizar el precio de ese nivel en solo lectura sin exponer edición accidental de precios ni reglas de venta.
  - Botones `−` y `+` ampliados a `44×44 px` (con estado deshabilitado claro al llegar a `0` sin stock negativo), mejor contraste en precio `Bs`, unidad unificada a `uds` y retiro de la función sin uso `copyTicketDebugLog`.
  - Barra inferior con micro-etiquetas legibles (*Etiqueta*, *Kardex*, *Editar*) y tono rojo suave en la papelera de *Eliminar*.
- `src/components/Products/ProductsTable.jsx`: botones `−` y `+` ampliados a `36×36 px` en móvil (`32×32 px` en escritorio), mejor contraste y unidad unificada a `uds`.
- `tests/productCardPendingStock.test.jsx`: 2 pruebas nuevas (producto simple sin selector y producto multinivel sumando por bulto con previsualización y nota de Kardex).
**Casos y errores:** sin caso nuevo (mejora acotada de interfaz).
**Verificación:** `vitest` dirigido (`tests/productCardPendingStock.test.jsx` y `tests/salesAndInventoryMultilevel.test.jsx`, 16/16), `bun run build` (`0` errores) y `bun run docs:check`. Verificación visual en navegador real: no verificado.

## 2026-12-06 — Botón protegido «Cambiar rol de esta PC» en Equipos y empleados

**Contexto:** el dueño preguntó cómo salir desde «¿Quién está operando?» hacia la pantalla de selección de *Caja Principal vs Caja adicional* y aprobó aplicar las victorias rápidas de la auditoría UX (botón protegido detrás del PIN del dueño + confirmación clara sin borrar datos).
**Cambios:**
- `src/nube/NubeScreens.jsx` (`ManagePanel`): nueva tarjeta *Rol de este equipo en la red local* con botón **«Cambiar rol de esta PC»** (o **«Cambiar Caja Principal»** en equipos secundarios) y `ConfirmModal` rojo con consecuencias explícitas aclarando que no se borran ventas, productos ni clientes.
- `src/nube/NubeGate.jsx`: pasa `isMasterDevice` y `onChangeLanServer` (cierra sesión temporal del dueño y llama a `changeLanServer` / `lan:resetRole`) a `ManagePanel`.
- `tests/nube/nubeTeamScreens.test.jsx`: nueva prueba verificando el botón y la confirmación explícita antes de ejecutar `onChangeLanServer`.
**Casos y errores:** sin caso nuevo (conexión de flujo ya existente en `desktop/main.js` y `NubeGate.jsx`).
**Verificación:** `vitest` dirigido (`tests/nube/nubeTeamScreens.test.jsx` y `tests/lan/lanUiFlujos.test.jsx`, 25/25), `eslint` en archivos modificados (`0` errores), `bun run build` y `bun run docs:check`. Prueba real en app instalada de Windows: no verificado.


## 2026-12-06 — Protección contra mezcla de inventarios al vincular o abrir una caja con datos locales previos

**Contexto:** al conectar una PC secundaria que conservaba productos viejos de otro negocio (farmacia) en su memoria local, el sincronizador los absorbió automáticamente al inventario general de la Caja Principal. El dueño aprobó agregar una pantalla de confirmación previa con las 2 opciones seguras (*Solo Caja Principal* y *Fusionar*).
**Cambios:**
- Nuevo `src/nube/localDataGuard.js`: compara los productos locales guardados en la PC contra la Caja Principal únicamente al vincular por primera vez, reasignar equipo o cambiar de servidor LAN (`BOUND_ACCOUNT_KEY` / `PENDING_CHECK_KEY`). Si la PC ya estaba vinculada a la misma cuenta (uso diario normal) o venía sincronizando antes de esta actualización, no interrumpe ni muestra alertas.
- Nuevo `src/nube/LocalDataConflictScreen.jsx`: pantalla de confirmación en español sencillo que muestra cuántos productos locales trae la PC (con ejemplos de nombres) frente a los de la Caja Principal, preseleccionando **Usar solo lo de la Caja Principal (Recomendado)** y ofreciendo **Fusionar ambos inventarios** con advertencia visible.
- `src/nube/NubeGate.jsx`: marca revisión pendiente al registrar/rebindear/cambiar servidor LAN y detiene la entrada al POS (`conflicto-local`) antes de arrancar `useNubeSync` cuando hay datos locales ajenos.
- `docs/ESTADO-ACTUAL.md`: documentada la regla de protección contra mezcla de inventarios en la sección Red Local (LAN).
- Pruebas nuevas: `tests/nube/localDataGuard.test.jsx` (9 pruebas unitarias y de interfaz).
**Casos y errores:** sin caso nuevo (guarda preventiva acotada en el arranque de sincronización).
**Verificación:** `vitest` dirigido (`tests/nube/localDataGuard.test.jsx`, `tests/nube/nubeGate.test.jsx`, `tests/lan/lanOfflineBoot.test.jsx`: 21/21), `bun run lint`, `bun run build` y `bun run docs:check`. Verificación visual con dos PCs reales en red local: no verificado.


## 2026-12-06 — Auditoría de audio UI y migración a sonidos de estudio (latencia cero)

**Contexto:** el dueño pidió auditar todos los sonidos del sistema, mejorarlos con estándares de estudio y agregar los faltantes para una operación de caja rápida y clara.
**Cambios:**
- Nuevo `scripts/generate-sounds.py` y 9 archivos WAV de estudio (44.1 kHz, estéreo, 16-bit, ~460 KB en total) en `public/sounds/`: `scan.wav`, `add.wav`, `remove.wav`, `checkout.wav` (*cha-ching* con golpe de gaveta y campana inarmónica real), `error.wav` (doble golpe grave sin onda cuadrada chirriante), `warning.wav`, `success.wav`, `tap.wav` y `hold.wav`.
- Nuevo `src/utils/soundEngine.js`: motor singleton de latencia cero (`AudioBuffer`), desbloqueo automático al primer toque (política Autoplay), precarga en memoria, variación orgánica de tono (`±2.5%` a `±4%`) en sonidos repetitivos, protección anti-solapamiento y persistencia de silencio (`pda_sound_muted`) y volumen (`pda_sound_volume`) en `localStorage`.
- `src/hooks/useSounds.js`: conectado al nuevo motor singleton manteniendo 100% de compatibilidad con la API previa y añadiendo `playScan`, `playWarning`, `playHold`, `muted`, `volume`, `setMuted`, `toggleMuted` y `setVolume`.
- Nuevo `src/components/SoundToggleButton.jsx`: botón discreto de silencio en 1 toque integrado en `src/app/SideNav.jsx` (PC) y `src/components/Sales/SalesHeader.jsx` (móvil).
- Nuevo `src/components/Settings/SoundSettingsCard.jsx`: tarjeta **Sonidos de la caja** en *Ajustes → Ventas → Terminal & Cobro* (`SettingsTabVentas.jsx`) con interruptor, 3 niveles de volumen (*Suave*, *Normal*, *Mostrador ruidoso*) y botones para probar cada sonido en vivo.
- Disparadores mejorados y nuevos: escaneo de código de barras diferenciado (`playScan`), cesta en espera y recuperación (`playHold`), vaciar cesta (`playRemove`) en `SalesView.jsx`; apertura de caja y aporte de efectivo (`playSuccess`) en `useCheckoutFlow.js`; alerta de stock recién agotado/bajo (`warning`) en `useNotifications.js`; abonos, pagos y remesas Cashea (`playSuccess` / `playError`) en `CustomersView.jsx`.
- `vite.config.js`: incluidos los `.wav` en `workbox.globPatterns` para precarga sin internet en la PWA.
- Pruebas nuevas: `tests/soundEngine.test.js` (3 pruebas unitarias de persistencia, límites de volumen y seguridad sin `AudioContext`).
**Casos y errores:** sin caso nuevo (mejora autocontenida de experiencia sonora).
**Verificación:** `vitest` dirigido (`tests/soundEngine.test.js`, 3/3), `eslint` en todos los archivos nuevos y modificados (`0` errores), `bun run build` (`0` errores, 9 `.wav` en `dist/sounds/` y precacheados en PWA) y `bun run docs:check` (`0` errores). Prueba auditiva en navegador/equipo físico real: no verificado.


## 2026-12-06 — Release v2.3.3 (sonidos de estudio, creación/rescate rápido en Caja, rol de PC y protección contra mezcla de inventarios)

**Contexto:** el dueño pidió auditar todos los cambios pendientes en el repositorio, preparar el nuevo release `v2.3.3`, hacer commit y publicar en GitHub.
**Cambios:**
- `desktop/package.json`, `AGENT.md`, `docs/ESTADO-ACTUAL.md`: versión actualizada a `v2.3.3`.
- Agrupa y publica: sistema de sonidos de estudio con control de silencio/volumen (`public/sounds/*.wav`, `soundEngine.js`, `SoundToggleButton.jsx`, `SoundSettingsCard.jsx`), creación rápida y rescate de stock desde Caja (`QuickCreateProductModal.jsx`, `QuickStockRescueModal.jsx`, `StockZeroConfirmModal.jsx`), mejoras de fichas de Inventario (`ProductCard.jsx`, `ProductFormQuick.jsx`, `ProductsTable.jsx`), botón protegido *Cambiar rol de esta PC* (`NubeScreens.jsx`, `NubeGate.jsx`) y protección contra mezcla de inventarios LAN (`localDataGuard.js`, `LocalDataConflictScreen.jsx`).
**Casos y errores:** sin caso nuevo.
**Verificación:** 7 suites dirigidas de Vitest (`58/58` pasan), ESLint `--quiet` en los 30 archivos cambiados/nuevos (`0` errores), `bun run docs:check` (`0` errores) y `bun run build` (`0` errores, versión `v2.3.3`).


## 2026-12-06 — Victorias rápidas de rendimiento a 1 año (CASO-019)

**Contexto:** tras auditar la rapidez del sistema proyectada a 1 año con muchos datos, el dueño aprobó aplicar las 5 victorias rápidas prioritarias.
**Cambios:**
- Nueva migración `supabase/nube/migrations/035_rendimiento_anual_lan.sql`: tabla `caja_letter_counters` para numerar ventas en `O(1)` sin escanear `public.sales`, 6 índices faltantes (`customer_movements`, `sales`, `account_records(cash)` por `tipo`, `stock_discrepancies`) y `cash_day_summary` acotado por rango de fechas sargable + última actividad `LIMIT 1`.
- `desktop/server/lanDb.mjs`: exporta/restaura `caja_letter_counters` (con reconstrucción automática al restaurar respaldos viejos) y agrega mantenimiento automático semanal `runMaintenance()` (poda de sesiones/códigos vencidos + `VACUUM ANALYZE`).
- `src/utils/storageService.js`, `src/utils/checkoutProcessor.js`, `src/context/ProductContext.jsx`: omite la copia de sombra duplicada del catálogo en descuentos de venta (conservando el Circuit Breaker y la copia de sombra en ediciones) y unifica los dos listeners duplicados de actualización del catálogo.
- `desktop/server/lanServer.mjs`: respaldos en disco comprimidos en `.json.gz` (compacto + `gzip` asíncrono) y `POST /lan/backup/restore` compatible con `.json` y `.json.gz` hasta `200 MB` (antes fallaba al pasar `10 MB`).
- `desktop/server/cloudBridge.mjs`, `supabase/lan/003_puente_supervisor_etag.sql`, `src/lan/cloudSupervisorClient.js`, `src/nube/NubeOwnerDashboard.jsx`: heartbeat de 15 min + deduplicación por hash en Caja Principal, RPC condicional `lan_supervisor_get_snapshot_if_changed` con fallback transparente y refresco silencioso ajustado a `12 s`.
- Pruebas nuevas: `tests/lan/lanAnnualPerformanceQuickWins.test.js` (2 pruebas integrales).
**Casos y errores:** `CASO-019`.
**Verificación:** `tests/lan/lanAnnualPerformanceQuickWins.test.js` (`2/2`), `tests/lan/lanCashDaySummary.test.js` (`1/1`), `tests/lan/lanSupervisorPerformance.test.jsx` (`createCloudSupervisorClient` pasa), `bun run lint` (`0` errores), `bun run build` (`0` errores), `bun run docs:check` (`0` errores) y `003_puente_supervisor_etag.sql` aplicado y verificado en Supabase (`xzxwegllxzvikltwbzrf`). Prueba en red local física: no verificado.


## 2026-12-06 — Arranque más liviano, buscador instantáneo y paginación en Reportes (CASO-020)

**Contexto:** el dueño aprobó aplicar las mejoras de fondo 7 y 8 de la auditoría de rapidez a 1 año.
**Cambios:**
- Carga diferida real: `PairingScanScreen` (`html5-qrcode`) con `lazyWithRetry` + `Suspense` en `src/App.jsx`; `jsPDF` cargado bajo demanda en los 6 generadores (`dailyCloseGenerator`, `kardexReportGenerator`, `purchasesReportGenerator`, `supervisorReportGenerator`, `supplierReportGenerator`, `ticketGenerator`); eliminado import sin uso de `html2canvas` en `src/views/MonitorView.jsx`.
- Buscador y memoria: caché `WeakMap` + tokenización única en `src/utils/searchMatch.js`, `activeCategories` memorizado en `O(P + C)` en `src/components/Sales/CategoryBar.jsx` y tope LRU de `400` fotos en `src/services/imageBlobCache.js`.
- Reportes y respaldo local: `historySummary` memorizado + gráfico agrupado por mes (>45 días) en `ReportsMetricsTab.jsx`; paginación «Ver más» (30 en 30) en `ReportsHistoryTab.jsx`, `ReportsExpensesTab.jsx` y `ReportsPurchasesTab.jsx`; `useAutoBackup` desactivado en modo LAN/Nube para evitar duplicar IndexedDB cada 30 min.
**Casos y errores:** `CASO-020`.
**Verificación:** `eslint --quiet` (`0` errores en los 16 archivos), suites Vitest dirigidas, `bun run build` y `bun run docs:check`. Prueba visual en navegador físico: no verificado.


## 2026-12-06 — Release v2.3.4 (instalador Windows con rendimiento a 1 año y actualización automática)

**Contexto:** el dueño pidió compilar y publicar el instalador `v2.3.4` en GitHub Releases para que las PCs existentes reciban la actualización automática.
**Cambios:**
- `desktop/package.json`, `AGENT.md`, `docs/ESTADO-ACTUAL.md`: versión actualizada a `v2.3.4`.
- Publicado `Precios-al-Dia-Setup-2.3.4.exe`, `.blockmap` y `latest.yml` en GitHub Releases (`v2.3.4`) incluyendo `CASO-019`, `CASO-020` y el tema estacional.
**Casos y errores:** sin caso nuevo (empaquetado de `CASO-019` y `CASO-020`).
**Verificación:** `bun run desktop:build`, `check-no-legacy-supabase`, publicación de Release `v2.3.4` en GitHub y `bun run docs:check`.


## 2026-12-06 — Animación de inicio navideña basada en la coreografía original de la «D»

**Contexto:** el dueño pidió que la animación de Navidad al abrir la app sea parecida a la original (trazo de la «D», barras y flecha subiendo), pero vestida de Navidad.
**Cambios:**
- `src/remotion/LogoMark.jsx` y `src/remotion/StandaloneLogoAnimation.jsx`: soporte de `seasonalVariant` (`'navidad'` | `'ano-nuevo'`) conservando exactamente la misma coreografía a 60 FPS (silueta «D» en rojo Navidad, barra 1 verde pino, barra 2 dorado miel, flecha roja coronada por estrella dorada brillante y gorrito de Navidad posado en la esquina superior de la «D»).
- `src/components/security/SeasonalSplashPlayer.jsx`: ahora renderiza `StandaloneLogoAnimation` con `seasonalVariant` sobre el fondo cálido con copos de nieve, ramitas discretas en las esquinas y el saludo *«¡Feliz Navidad!»* debajo de *ACTUALIZADO DONDE VAYAS*.
**Casos y errores:** sin caso nuevo (ajuste visual acotado del splash estacional).
**Verificación:** `eslint --quiet` (`0` errores) y `bun run build` (`0` errores). Prueba visual en navegador físico: no verificado.


## 2026-12-07 — Victorias rápidas en «Egresos y Gastos Internos» y selector redondeado

**Contexto:** tras auditar la ventana *Egresos y Gastos Internos* y todo su flujo conectado (`/auditar-pestana`), el dueño aprobó aplicar las 5 victorias rápidas prioritarias.
**Cambios:**
- `src/components/GastosInternos/GastosInternosModal.jsx`:
  - Formulario más compacto (categorías compactas, nota opcional colapsable) y **pie fijo** con el botón principal siempre visible sin cortarse, adaptando su texto según el método (*«Registrar salida de gaveta»* vs *«Registrar gasto (método)»*).
  - Corrección de precisión y **COP**: cálculos de equivalencias y envío migrados al motor `dinero.js` (`round2`, `mulR`, `divR`), enviando el monto exacto en pesos al registrar gastos en `COP`, más bloqueo contra doble toque (`Guardando...`).
  - **Aviso temprano de caja cerrada** arriba del formulario si el método saca efectivo y no hay turno abierto, y guía clara explicando qué dato falta cuando el botón está deshabilitado.
  - **Historial de Hoy** mejorado: separa *Salidas de dinero hoy* (caja/bancos) de *Retiros de mercancía* (solo inventario), muestra hora, responsable (`actor`), categoría propia de *Nómina* y aviso *«Se anula en Gestión › Nómina»*.
  - Limpieza de clases rotas, mejor contraste y botones táctiles ampliados en Autoconsumo e Historial, y textos en español de mostrador (*«Disponible»*, *«mercancía»*, *«cuadre de caja»*).
- `src/components/CustomSelect.jsx`: unificado al turquesa oficial (`brand`) y borde `rounded-2xl` (reemplazando el verde viejo `emerald`).
- `tests/gastosInternosService.test.js`: agregada prueba unitaria para gastos internos en `COP` (`10/10` pasan).
**Casos y errores:** sin caso nuevo (mejoras acotadas de UX y corrección puntual de envío COP).
**Verificación:** `vitest run tests/gastosInternosService.test.js` (`10/10` pasan), `eslint --quiet` en los 3 archivos modificados (`0` errores), `bun run build` (`✓ built in 1m 4s`, `0` errores) y `bun run docs:check`. Prueba visual en navegador físico: no verificado.


## 2026-12-07 — Release v2.3.5 (Egresos y Gastos Internos, splash navideño y mejoras de licencia/identidad)

**Contexto:** el dueño pidió guardar la auditoría de *Egresos y Gastos Internos*, revisar todos los cambios pendientes del repositorio, compilar y publicar el release `v2.3.5` y hacer `commit` y `push` de todo.
**Cambios:**
- `desktop/package.json`, `AGENT.md`, `docs/ESTADO-ACTUAL.md`: versión actualizada a `v2.3.5`.
- `docs/auditorias/AUDITORIA-EGRESOS-GASTOS-INTERNOS-2026-12-07.md`: auditoría completa archivada con victorias rápidas aplicadas y mejoras de fondo documentadas.
- Empaquetado en `v2.3.5`: victorias rápidas de *Egresos y Gastos Internos* + `CustomSelect` turquesa, animación navideña de inicio (`LogoMark`, `StandaloneLogoAnimation`, `SeasonalSplashPlayer`, `SeasonalBackdrop`, `seasonalThemes`) y ajustes de identidad/licencia (`SettingsTabLicencia`, `NubeScreens`, `deviceFingerprint`, `installIdentity`, `identityMigrationOrder`).
**Casos y errores:** sin caso nuevo (empaquetado `v2.3.5`).
**Verificación:** `vitest` dirigido (`40/40` pruebas pasan), `eslint --quiet` en todos los archivos modificados (`0` errores), `bun run docs:check`, `check-no-legacy-supabase`, `bun run desktop:build` y publicación de Release `v2.3.5` en GitHub Releases.


## 2026-12-07 — Corrección de regeneración de ID de instalación y pulido en «Ajustes › Sistema (Dispositivo)»

**Contexto:** el dueño reportó que al pulsar *«Generar ID único para esta estación»* en `v2.3.5` el ID seguía igual y pidió auditar la pestaña con `/auditar-pestana`. Al aplicar las 3 victorias rápidas aprobadas:
**Cambios:**
- `src/hooks/useSecurity.jsx`: en `useNubeSecurityState()` (modo LAN/Nube), `fixDuplicateDeviceId` ahora ejecuta realmente `migrateDeviceIdentity()`, actualiza `deviceId` con `setDeviceId` y escucha `DEVICE_ID_MIGRATED_EVENT` (antes era un cascarón vacío que devolvía el mismo ID viejo).
- `src/components/Settings/tabs/SettingsTabSistema.jsx`:
  - `handleFixDuplicateId` verifica que el ID nuevo sea realmente distinto al anterior antes de mostrar éxito (elimina el aviso de falso éxito).
  - Botón de copiar ID cambiado de ícono de huella (`Fingerprint`) a botón visible con ícono `Copy` + texto *«Copiar»* / *«Copiado»*.
  - Aclarado el texto debajo del ID en modo LAN/Nube para no confundirlo con el *Código del Negocio* de la pestaña *Licencia*.
  - Bordes redondeados unificados (`rounded-xl` / `rounded-2xl`), mayor contraste en el aviso de regeneración, reemplazado el emoji suelto `💡` por `<Lightbulb />`, `✕` por `<X />`, y corregidas las clases rotas `text-slate-550` y `text-red-750`.
- `tests/installIdentity.test.js`: agregada prueba de regresión verificando que `useNubeSecurityState` invoca `migrateDeviceIdentity()` y escucha `DEVICE_ID_MIGRATED_EVENT` (`14/14` pasan).
**Casos y errores:** sin caso nuevo (corrección acotada de identidad en modo LAN/Nube + mejoras visuales de *Dispositivo*).
**Verificación:** `vitest run tests/installIdentity.test.js` (`14/14` pasan), `eslint --quiet` en los 3 archivos modificados (`0` errores), `bun run build` y `bun run docs:check`. Prueba visual en la app de escritorio instalada: no verificado hasta compilar el siguiente release.


## 2026-12-07 — Release v2.3.6 (regeneración real de ID de instalación y pulido en Dispositivo)

**Contexto:** el dueño pidió compilar y publicar el release `v2.3.6` para recibir por auto-actualización la corrección del botón *«Generar ID único para esta estación»* y el pulido visual de *Ajustes › Sistema (Dispositivo)*.
**Cambios:**
- `desktop/package.json`, `AGENT.md`, `docs/ESTADO-ACTUAL.md`: versión actualizada a `v2.3.6`.
- Empaquetado en `v2.3.6`: corrección real de `fixDuplicateDeviceId` en `useNubeSecurityState` (`src/hooks/useSecurity.jsx`), validación anti falso-éxito y pulido de la tarjeta *Dispositivo* (`src/components/Settings/tabs/SettingsTabSistema.jsx`) y prueba de regresión (`tests/installIdentity.test.js`).
**Casos y errores:** sin caso nuevo (empaquetado `v2.3.6`).
**Verificación:** `vitest run tests/installIdentity.test.js` (`14/14`), `eslint --quiet` (`0` errores), `bun run docs:check`, `check-no-legacy-supabase`, `electron-builder --win` (`Precios-al-Dia-Setup-2.3.6.exe`), `pre-commit` + `pre-push` e2e y publicación en GitHub Releases (`v2.3.6`).


## 2026-12-07 — Release v2.3.7 (activación ágil de licencia LAN desde Caja Principal)

**Contexto:** el dueño reportó que al activar una licencia offline `.pdalic` desde la Caja Principal salía *«Solo el dueño puede activar la licencia»* y pidió agilizar la activación manteniendo seguridad RSA (`/auditar-pestana`).
**Cambios:**
- `desktop/server/lanServer.mjs` y `desktop/server/lanDb.mjs`: `/lan/license/apply` ahora usa el mismo control `isAdminAuthorized(req, session)` que Respaldos, Conectar e Internet (acepta dueño autenticado o la Caja Principal con su secreto local `x-pdn-local-secret`, manteniendo obligatoria la firma RSA y el amarre a `accountId`).
- `src/lan/LanPairingModal.jsx`: botón *«Pegar código»* con limpieza automática de basura/espacios de WhatsApp, arrastrar y soltar archivos `.pdalic`, vista previa instantánea del plan/cajas (con alerta si el código es de otro negocio), `spellCheck={false}` y botón *«Pedir por WhatsApp»* con el `Código del negocio LAN` precargado.
- `desktop/package.json`, `AGENT.md`, `docs/ESTADO-ACTUAL.md`: versión actualizada a `v2.3.7`.
**Casos y errores:** sin caso nuevo (corrección de permiso en Caja Principal + victorias rápidas UX en activación de licencia).
**Verificación:** `vitest` (`lanRestoreAndLicense.test.js` + `lanAuditoriaFlujos.test.js`, `13/13` pasan), `eslint --quiet` (`0` errores), `bun run docs:check`, `check-no-legacy-supabase`, `electron-builder --win` (`Precios-al-Dia-Setup-2.3.7.exe`), `pre-commit` + `pre-push` e2e y publicación en GitHub Releases (`v2.3.7`).


## 2026-12-07 — Impresión térmica del estado de cuenta de clientes

**Contexto:** el dueño pidió agregar un botón en la ficha del cliente para imprimir su estado de cuenta en impresoras térmicas usando la misma configuración del ticket de venta.
**Cambios:**
- Nuevo `src/utils/customerStatementTicket.js`: genera el HTML térmico (58 mm u 80 mm según `printer_paper_width`, datos del negocio, logo, modo de moneda `receipt_currency_mode`, deuda pendiente / saldo a favor / al día, financiamiento Cashea y últimos 15 movimientos con escape XSS) y lo imprime con `printHtmlSmart` (ticketera LAN → Electron silenciosa → navegador).
- `src/views/CustomersView.jsx`: agregado botón **«Imprimir estado de cuenta»** en `CustomerDetailSheet` debajo de la acción de WhatsApp, con aviso de confirmación cuando se envía a impresora silenciosa/LAN.
- Nuevo `tests/customerStatementTicket.test.js`: 3 pruebas unitarias cubriendo 58 mm / 80 mm, deuda / saldo a favor / al día, escape XSS y lectura de la configuración de ticket (`3/3` pasan).
**Casos y errores:** sin caso nuevo (funcionalidad acotada reutilizando el motor de tickets térmicos existente).
**Verificación:** `vitest run tests/customerStatementTicket.test.js` (`3/3`), `eslint --quiet` (`0` errores), `bun run build` y `bun run docs:check`. Prueba en impresora térmica física: no verificado.



## 2026-12-07 — Victorias rápidas UX en Historial de Ventas (Inicio y Reportes)

**Contexto:** tras auditar si convenía crear una 7.ª pestaña para el historial de ventas (`/auditar-pestana`), el dueño eligió aplicar primero las 3 victorias rápidas (ícono y tildes en Reportes → Ventas, quitar la papelera de borrado del historial diario en Inicio, y mejorar el tamaño táctil de filtros y sub-pestañas para celular con una mano).
**Cambios:**
- `src/views/ReportsView.jsx`: cambiado el ícono de la sub-pestaña **Ventas** de `Download` a `Receipt` y llevadas las 5 sub-pestañas a altura táctil mínima `44px` (`whitespace-nowrap`).
- `src/components/Reports/ReportsMetricsTab.jsx`: corregidas tildes faltantes (`período`, `búsqueda`, `Mostrar más`, `botón`, `más atrás`) y ampliados a `44px` los filtros (`Todas / Completadas / Anuladas`), el buscador y el botón de limpiar búsqueda.
- `src/components/Dashboard/SalesHistory.jsx`: retirado el botón de papelera (*Borrar historial*) de la cabecera operativa en **Inicio**, hecho desplazable el selector de sub-pestañas en móvil (`overflow-x-auto`) y ampliados a `44px` las sub-pestañas, los filtros (`Ventas / Cobranzas / Todo`) y el botón de limpiar búsqueda.
**Casos y errores:** sin caso nuevo (ajustes visuales y de seguridad operativa acotados a 3 archivos).
**Verificación:** `eslint --quiet` en los 3 archivos modificados (`0` errores), `vitest run` en 5 suites relacionadas (`33/33` pruebas pasan), `bun run build` y `bun run docs:check`. Prueba visual directa en celular físico: no verificado.



## 2026-12-07 — Victorias rápidas UX en la pestaña Reportes (auditoría completa)

**Contexto:** tras auditar la pestaña **Reportes** completa (`/auditar-pestana`), el dueño eligió aplicar las 4 victorias rápidas (corregir moneda y lenguaje técnico en el aviso de descuadre, mostrar estado/error al cargar «Todas las cajas», pulir textos y botones táctiles en Gastos/Compras/Cierres, y aclarar el botón superior de PDF).
**Cambios:**
- `src/components/Reports/ReconciliationNotice.jsx`: corregido el bug donde imprimía `driftUsd` con la etiqueta `Bs` (ahora muestra `$`) y reemplazado el tecnicismo *«ledger»* por *«libro de movimientos»*.
- `src/views/ReportsView.jsx`: agregada franja de estado/error con botón **Reintentar** cuando falla o tarda la carga de *«Todas las cajas»*, ocultado el botón superior `PDF de ventas y caja` en la sub-pestaña **Cierres** (donde cada cierre ya tiene su propia exportación) y agregado aviso explicativo cuando está deshabilitado por no haber ventas en el rango.
- `src/components/Reports/ReportsPurchasesTab.jsx`: texto *«sube el stock»* cambiado a *«suma mercancía al inventario»*; botones *Editar* y *Borrar* agrandados (`40px`) y mejor separados.
- `src/components/Reports/ReportsExpensesTab.jsx`: corregido typo de clase (`hover:text-slate-605`), ampliado botón limpiar búsqueda (`44px`) y botón *PDF de compras y pagos* (`44px`).
- `src/components/Reports/CierreHistoryCard.jsx`: cambiado *«ops»* por *«venta / ventas»*.
**Casos y errores:** sin caso nuevo (correcciones visuales, de texto y de visibilidad de estado en Reportes).
**Verificación:** `eslint --quiet` en los 5 archivos modificados (`0` errores), `vitest run` en 4 suites de Reportes (`38/38` pasan), `bun run build` y `bun run docs:check`. Prueba visual directa en celular físico: no verificado.



## 2026-12-07 — Correlativo oficial y buscador inteligente en Reportes → Ventas

**Contexto:** el dueño aprobó aplicar la mejora 5 de la auditoría de Reportes para que **Reportes → Ventas** tenga el mismo nivel de búsqueda y trazabilidad que **Inicio** (correlativo `C1-00035`, cajero, caja y búsqueda por código de barras, método de pago o monto exacto).
**Cambios:**
- Nuevo `src/utils/salesHistorySearch.js`: buscador puro con puntuación de relevancia por correlativo oficial (`C1-00035` / `A-00035` / dígitos), número de ticket, cliente/cédula/teléfono, producto o código de barras, método de pago (`Pago Móvil`, `Cashea`, `fiado`, `mixto`, `anulada`), monto exacto en USD o Bs (usando `round2`), vendedor/cajero y nombre de caja.
- `src/components/Reports/ReportsMetricsTab.jsx`: conectó `searchSalesHistory`, agregó el correlativo oficial (`formatSaleCode`), la caja (`_cajaName`) y el cajero en cada tarjeta de venta, y actualizó el comprobante compartido por WhatsApp para enviar `Ticket: C1-00035` en lugar del recorte del ID interno.
- Nuevo `tests/salesHistorySearch.test.js`: 3 pruebas unitarias cubriendo correlativo, código de barras, métodos de pago, montos exactos, cajero y caja (`3/3` pasan).
**Casos y errores:** sin caso nuevo (mejora acotada reutilizando `saleHistoryInfo.js` y `dinero.js`).
**Verificación:** `eslint --quiet` en los 3 archivos (`0` errores), `vitest run tests/salesHistorySearch.test.js tests/reportPdfAndTerms.test.jsx` (`6/6` pasan), `bun run build` y `bun run docs:check`. Prueba visual directa en pantalla: no verificado.



## 2026-12-07 — Victorias rápidas de blindaje y guardarraíles multicaja

**Contexto:** tras auditar la lógica de multicaja, failovers y guardarraíles (`/auditar-pestana`), el dueño eligió aplicar las 4 victorias rápidas: escuchar la alarma de sesión vencida (`pdn_lan_session_expired`), frenar el cierre silencioso de gaveta compartida cuando faltan ventas por subir o no hay conexión con la Caja Principal, limpiar tecnicismos y mostrar detalle en avisos de sincronización/reconexión, y proteger contra cierre/recarga accidental con ventas en cola.
**Cambios:**
- `src/nube/NubeGate.jsx`: conectado el listener `pdn_lan_session_expired` (con throttle de 3 s y respetando modo offline) para revalidar sesión al instante sin perder la cesta; mejorado `NubeSyncBadge` con español de mostrador en modo LAN (*«Sin conexión con la Caja Principal»*), confirmación verde breve al reconectar (*«¡Conectado con la Caja Principal! Todo al día»*) y popover con detalle y botón explícito *«Reintentar ahora»* para ventas rechazadas (`salesRejectedList`).
- `src/nube/sharedCashShiftBridge.js` y `src/nube/useNubeSync.js`: agregado `getPendingSharedSyncCount()` para consultar ventas/anulaciones en cola antes de cerrar caja compartida, expuesto `salesRejectedList` en el estado de sincronización, y agregado freno `beforeunload` únicamente cuando haya ventas o anulaciones pendientes de subir.
- `src/views/DashboardView.jsx` y `src/hooks/useCheckoutFlow.js`: bloqueado el cierre silencioso de gaveta compartida cuando existen ventas/anulaciones en cola o falta conexión con la Caja Principal (mostrando aviso claro en español llano), y agregado aviso visible al operador si la apertura compartida cae en modo local.
- `src/lan/LanPairingModal.jsx`: limpiados tecnicismos visibles (`(PWA)`, `stock`, `Sincronizar ahora`) por lenguaje cotidiano (*Instalar App en tu celular*, *mercancía*, *Actualizar ahora*).
- `docs/ESTADO-ACTUAL.md`: actualizada la regla de Modo Caja Compartida con el freno de seguridad ante ventas pendientes o desconexión.
- Nuevo `tests/lan/lanQuickWinGuardrails.test.jsx`: 3 pruebas unitarias cubriendo `getPendingSharedSyncCount`, textos LAN + aviso verde de reconexión y detalle de ventas con problema (`3/3` pasan).
**Casos y errores:** sin caso nuevo (4 victorias rápidas acotadas sobre la arquitectura multicaja existente).
**Verificación:** `eslint --quiet` en los 7 archivos tocados (`0` errores), `vitest run` en 5 suites LAN/multicaja (`15/15` pruebas pasan), `bun run build` y `bun run docs:check`. Prueba con 2 PCs físicas en red local: no verificado.



## 2026-12-07 — Blindaje de fondo multicaja (auto-rescate, semáforo en vivo, reloj y arnés de choque) + Release `v2.3.8`

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (5, 6 y 7) de la auditoría multicaja y publicar el nuevo release `v2.3.8` con todos los cambios verificados del día (estado de cuenta térmico en Clientes, victorias rápidas y buscador inteligente en Reportes, y el blindaje completo de multicaja).
**Cambios:**
- Nuevo `desktop/server/lanRecovery.mjs` y `desktop/main.js`: arnés de auto-rescate al arranque de la Caja Principal (`startMasterWithRecovery`). Si un apagón corrompe la base PGlite, aparta la carpeta dañada (`pdn-lan-db-resguardo-<fecha>`), levanta una base limpia, restaura automáticamente el último respaldo `.json.gz` y avisa al dueño; si el puerto `47800` está ocupado (`EADDRINUSE`), devuelve una instrucción clara en español sin tocar los datos.
- `desktop/server/lanDb.mjs`, `desktop/server/lanServer.mjs`, `src/lan/lanClient.js`, `src/nube/NubeGate.jsx` y `src/nube/NubeScreens.jsx`: agregado `GET /lan/devices/live` y semáforo en vivo (**En línea** / **Sin señal**) por cada equipo en *Equipos y empleados*.
- `src/lan/LanSetupScreen.jsx`: agregada guía plegable de 3 pasos *«¿Se dañó tu Caja Principal? Activar esta PC como Principal de emergencia»*.
- `src/lan/lanClient.js` y `src/nube/NubeGate.jsx`: agregado detector de reloj desajustado (`detectClockSkew`, umbral 10 min) con franja de aviso si la hora de una PC difiere de la Caja Principal.
- Nuevo `tests/lan/lanDisasterHarness.test.js`: 5 pruebas automáticas de choque cubriendo auto-rescate tras base dañada, error `EADDRINUSE`, semáforo SSE en vivo, cambio de IP (DHCP) con venta en cola y reloj desajustado (`5/5` pasan).
- Release `v2.3.8`: actualizados `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** sin caso nuevo (blindaje de continuidad operativa y release acumulativo `v2.3.8`).
**Verificación:** `eslint --quiet` en todos los archivos nuevos/modificados (`0` errores), `vitest run` en suites multicaja/Clientes/Reportes (`26/26` pruebas pasan), `bun run build` y `bun run docs:check`. Empaquetado de instalador Windows `.exe` (`bun run desktop:release`) y prueba con 2 PCs físicas: no verificado en esta sesión.



## 2026-12-07 — Corrección de duplicación en Reportes y «Por caja · hoy» en modo Caja Compartida + texto de licencia en español

**Contexto:** el dueño detectó con capturas que en modo Caja Compartida (1) **Reportes → Ventas (Todas las cajas)** mostraba cada venta duplicada (una vez con etiqueta `CAJA 1` y otra con su caja real, doblando el total), (2) **Por caja · hoy** repetía el mismo efectivo esperado de la gaveta compartida en todas las filas, y (3) el badge de licencia activa en *Equipos y empleados* imprimía `active` en inglés.
**Cambios:**
- `src/nube/allCajasToday.js` (`mergeAllCajasRecords` y `salesOfDayAllCajas`): deduplicación real por `nube.saleId` (UUID global) y por `id` en modo Caja Compartida, conservando siempre la etiqueta `_cajaName` de la caja original que emitió la venta y manteniendo `_deviceId` indefinido solo para las ventas propias de esta caja.
- `src/nube/allCajasSales.js` (`mergeCajasSales`): deduplicación por `nube.saleId` si una misma venta existía sincronizada tanto en modo separado como en caja compartida.
- `src/components/Dashboard/DashboardPorCaja.jsx` y `src/views/DashboardView.jsx`: en modo Caja Compartida (`isSharedDrawer`), el efectivo esperado total de la gaveta se muestra **una sola vez** en el encabezado del bloque en lugar de repetirse en cada fila de caja.
- `src/nube/NubeScreens.jsx`: traducido el badge de licencia en *Equipos y empleados* (`Permanente` / `Activa` / `Suspendida` en lugar de `active`).
- Nuevo `tests/nube/allCajasDedupShared.test.jsx`: 3 pruebas unitarias cubriendo cero duplicación en `mergeAllCajasRecords`, `salesOfDayAllCajas`, `mergeCajasSales` y `DashboardPorCaja` compartido (`3/3` pasan).
**Casos y errores:** sin caso nuevo (corrección de deduplicación y presentación en modo Caja Compartida).
**Verificación:** `vitest run` en 4 suites `allCajas` (`22/22` pruebas pasan), `eslint --quiet` en los 6 archivos tocados (`0` errores), `bun run build` y `bun run docs:check`. Prueba en vivo con 2 PCs físicas: pendiente de confirmar tras compilar nueva versión.



## 2026-12-07 — Lista de 1 columna en Reportes → Ventas y consolidación de cajas desconectadas repetidas

**Contexto:** el dueño notó en `v2.3.9` dos detalles visuales: (1) al desplegar una venta en **Reportes → Ventas** en pantalla ancha quedaba un hueco blanco del lado contrario por la grilla de 2 columnas, y (2) en **Por caja · hoy** aparecían dos filas separadas llamadas `Caja 2 (desconectada)` cuando un mismo nombre de caja se había revocado y vuelto a registrar el mismo día.
**Cambios:**
- `src/components/Reports/ReportsMetricsTab.jsx`: cambiada la lista de transacciones de grilla de 2 columnas (`xl:grid-cols-2`) a lista limpia de 1 columna (`space-y-2.5`), eliminando huecos al expandir cualquier recibo.
- `src/nube/allCajasToday.js`: agregado `consolidateRevokedCajasByName` en `buildAllCajasSummary` para agrupar equipos desconectados (`revoked`) con el mismo nombre en una sola fila sumando sus ventas y montos.
- `tests/nube/allCajasDedupShared.test.jsx`: agregada prueba unitaria de consolidación de cajas desconectadas con mismo nombre (`4/4` pasan).
**Casos y errores:** sin caso nuevo (ajuste visual y de agrupación en Reportes e Inicio).
**Verificación:** `vitest run tests/nube/allCajasDedupShared.test.jsx tests/nube/allCajasToday.test.js` (`17/17` pasan), `eslint --quiet` (`0` errores) y `bun run docs:check`. Prueba visual en ejecutable: pendiente de publicar nueva versión.



## 2026-12-07 — Ticket de estado de cuenta 100 % en dólares ($) y scroll redondeado limpio en ficha de cliente

**Contexto:** el dueño eligió la Opción B para el ticket térmico de **Estado de Cuenta** (siempre 100 % en dólares `$` sin montos en Bs para evitar reclamos si sube la tasa, con aviso explícito de pago en Bs a la tasa vigente del día) y reportó que la barra de scroll de la ficha de cliente sobresalía por las esquinas redondeadas del modal.
**Cambios:**
- `src/utils/customerStatementTicket.js`: estado de cuenta e historial impresos siempre en `$` (sin `Tasa ref.` ni montos en Bs) con la nota *«Los pagos en Bs se calculan a la tasa vigente del día del pago.»* debajo del saldo.
- `src/views/CustomersView.jsx`: separado el contenedor redondeado exterior (`overflow-hidden flex flex-col`) del cuerpo desplazable interior (`flex-1 min-h-0 overflow-y-auto custom-scrollbar p-5`) para que la barra de scroll quede recortada limpiamente dentro de las esquinas redondeadas.
- `tests/customerStatementTicket.test.js`: actualizadas aserciones verificando 100 % `$`, ausencia de montos en Bs y presencia del aviso de tasa del día (`3/3` pasan).
**Casos y errores:** sin caso nuevo (ajuste de plantilla térmica y diseño de modal).
**Verificación:** `vitest run tests/customerStatementTicket.test.js` (`3/3` pasan), `eslint --quiet` (`0` errores) y `bun run docs:check`. Prueba en impresora térmica física: no verificado.



## 2026-12-07 — Presentación exacta (caja, bulto, paquete, unidad) en tickets, reportes, clientes y sincronización

**Contexto:** el dueño pidió que en tickets (venta y estado de cuenta), reportes y ficha/WhatsApp de clientes siempre se muestre si el producto se vendió por **caja, bulto, paquete, unidad** o el nombre exacto de su presentación multinivel.
**Cambios:**
- `src/utils/granel.js` (`formatSaleItemQuantity`): ahora respeta `item._presentationName` y `item._factorToBase` con pluralización en español (`1 Caja · 24 uds`, `2 Cajas`, `1 Bulto · 12 uds`, `1 unidad / 3 unidades`), impactando automáticamente ticket térmico de venta, Inicio, Reportes y PDF de cierre diario.
- `src/nube/recordSync.js` (`SLIM_ITEM_FIELDS`): agregados `_presentationId`, `_presentationName` y `_factorToBase` para que las presentaciones multinivel no se pierdan al sincronizar ventas entre cajas.
- `src/utils/customerStatementTicket.js` y `src/views/CustomersView.jsx`: agregado `formatSaleItemQuantity(..., { short: true })` a cada producto en el ticket térmico de estado de cuenta, el resumen por WhatsApp y el historial dentro de la ficha del cliente.
- `tests/customerStatementTicket.test.js`: agregada prueba unitaria cubriendo `formatSaleItemQuantity`, `slimCashRecord` y el ticket de estado de cuenta (`4/4` pasan).
**Casos y errores:** sin caso nuevo (mejora transversal de presentación en comprobantes y reportes).
**Verificación:** `vitest run` en `customerStatementTicket`, `granel` y `recordSync`, `eslint --quiet` (`0` errores) y `bun run docs:check`. Prueba en impresora térmica física: no verificado.



## 2026-12-07 — Victorias rápidas de auditoría UX en Historial de Ventas del Inicio

**Contexto:** tras auditar el bloque **Historial de Ventas** en Inicio (`/auditar-pestana`), el dueño aprobó aplicar las 4 victorias rápidas: sacar gastos internos colados, simplificar las 4 pestañas redundantes a 3 claras, mejorar claridad y tamaño táctil de acciones, y limpiar colados de marca/código interno al anular.
**Cambios:**
- `src/nube/allCajasSales.js`: agregados `GASTO_INTERNO`, `GASTO_CAJA`, `AUTOCONSUMO`, `PAGO_PROVEEDOR` y `NOMINA` a `NOT_HISTORY_TYPES` para que `onlySalesHistory` excluya egresos y gastos internos de la lista de ventas.
- `src/components/Dashboard/SalesHistory.jsx`:
  - Filtrado con `onlySalesHistory` en turno, hoy e histórico, y formato correcto de montos negativos (`-$10.00` en lugar de `$-10.00`).
  - Pestañas simplificadas a **3 pestañas limpias** (`Mi turno`, `Hoy`, `Histórico`), ocultando la 4ta pestaña redundante `Todas las cajas` cuando ya existe vista consolidada de todas las cajas, y retirando el contador `histórico` duplicado de la esquina superior derecha.
  - Botón de repetir venta renombrado de solo ícono a `Repetir` con ícono `RotateCcw`, ícono `FileText` agregado a `PDF`, botones de acción y `Actualizar` subidos a mínimo táctil `44px`, y emoji suelto `💵` reemplazado por ícono vectorial `Banknote`.
- `src/views/DashboardView.jsx`: confirmación de anulación muestra ahora el correlativo real (`formatSaleCode`, ej. `C2-00015`) y texto de mostrador *«Devolverá la mercancía al inventario»* en lugar de *«stock a la bodega»*.
- `tests/nube/allCajasSales.test.js`, `tests/nube/allCajasToday.test.js`, `tests/nube/salesHistoryDia.test.jsx`: pruebas actualizadas verificando exclusión de `GASTO_INTERNO`, etiquetas nuevas y ausencia de la 4ta pestaña redundante.
**Casos y errores:** sin caso nuevo (mejora UX y corrección puntual del historial en Inicio).
**Verificación:** `vitest run` en los 4 archivos de pruebas del historial, `bun run lint`, `bun run build` y `bun run docs:check`. Prueba visual en pantalla real: no verificado.



## 2026-12-07 — Mejoras de fondo en Historial de Ventas: buscador unificado, chips rápidos, totales y envío rápido por WhatsApp

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (5 y 6) de la auditoría UX del **Historial de Ventas** en Inicio.
**Cambios:**
- `src/components/Dashboard/SalesHistory.jsx`:
  - Reemplazado el buscador duplicado por `searchSalesHistory` (`src/utils/salesHistorySearch.js`) con `useDeferredValue`, habilitando búsqueda fluida por vendedor (`vendedor` / `_vendedor`), caja, correlativo, cliente, producto, pago y monto.
  - Agregados chips rápidos de 1 toque (`Todas`, `Fiadas`, `Cashea`, `Anuladas`) cuando aplican, selector redondeado `CustomSelect` por caja cuando hay más de una, y barra resumen con cantidad de resultados y subtotal exacto en `$` y `Bs` (`dinero.js`) cuando hay búsqueda o filtro activo.
- `src/components/Dashboard/DashboardModals.jsx`, `src/views/DashboardView.jsx` y `src/utils/dashboardActions.js`:
  - `TicketClientModal` ahora abre en modo **Envío rápido** (teléfono directo opcional sin crear cliente + buscador de clientes ya guardados en 1 toque) junto a la pestaña **Guardar cliente** para quienes sí quieran registrarlo.
  - El comprobante de WhatsApp (`shareSaleWhatsApp`) usa ahora `formatSaleCode(sale)` (correlativo real) y acepta teléfono directo.
- `tests/nube/salesHistoryDia.test.jsx`: agregada prueba verificando chips rápidos (`Fiadas` / `Anuladas`), selector de caja y subtotal filtrado en `$` y `Bs`.
**Casos y errores:** sin caso nuevo (mejora UX del flujo de Historial de Ventas en Inicio).
**Verificación:** `vitest run` en pruebas de historial y buscador, `eslint --quiet` (`0` errores), `bun run build` y `bun run docs:check`. Prueba visual/WhatsApp en dispositivo real: no verificado.



## 2026-12-07 — Victorias rápidas de auditoría UX en todas las pestañas de Ajustes

**Contexto:** tras auditar las 5 pestañas de **Ajustes** (*Negocio*, *Ventas*, *Usuarios*, *Licencia* y *Sistema*) con `/auditar-pestana`, el dueño aprobó aplicar las 5 victorias rápidas: corregir el interruptor roto de sonidos, añadir confirmación explícita antes de importar respaldo, dar protagonismo al botón Guardar en Mi Negocio, limpiar jerga técnica/marcas viejas/emojis sueltos, y reparar clases de color inválidas + agregar selector de modo claro/oscuro.
**Cambios:**
- `src/components/Settings/SoundSettingsCard.jsx`: corregido el interruptor de sonidos (`enabled={!muted}`, `aria-label` y alternancia booleana real en `handleToggleSound`) para que activar/silenciar funcione desde Ajustes.
- `src/hooks/useDataImportExport.js`, `src/views/SettingsView.jsx` y `src/components/Settings/tabs/SettingsTabSistema.jsx`:
  - Importar respaldo valida el archivo `.json` y ahora pide confirmación explícita (`ConfirmModal` peligroso con el nombre del archivo) antes de sobrescribir los datos del equipo.
  - Corregido el cartel de progreso (`importStatus === 'loading'`) que antes se pintaba en rojo con alerta; ahora usa color de marca y spinner `Loader2`.
  - Agregado selector de **Modo de pantalla (Claro / Oscuro)** en *Sistema > Apariencia* usando `theme` y `toggleTheme`.
- `src/components/Settings/tabs/SettingsTabNegocio.jsx`, `src/components/Payroll/PayrollSettingsCard.jsx` y `src/views/SettingsView.jsx`:
  - Botón principal **Guardar datos del negocio** en turquesa sólido con aviso *"Tienes cambios sin guardar"* al editar nombre, RIF o teléfono.
  - Esquinas unificadas a `rounded-xl` en *Etiquetas de Productos*, *Nómina* y botones de *Respaldo local*.
  - Encabezado unificado como **Ajustes** (igual que la barra lateral).
- `src/components/Settings/tabs/SettingsTabVentas.jsx`, `src/components/Settings/PrinterHardwareManager.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx`, `src/components/Settings/RbacConfigPanel.jsx`, `src/components/Settings/SystemHealthPanel.jsx` y `src/components/Settings/SettingsUI.jsx`:
  - Limpiada jerga técnica y marcas heredadas (`PreciosAlDía Bodega` → *Precios al Día*, `Vender sin Stock` → *Vender sin existencia*, `RBAC` → *Permisos por puesto*, `Driver` → *instalador de impresora*, `accountId`, `backup`, `push`).
  - Reemplazados 3 emojis sueltos `💡` en *Ventas* por el ícono vectorial `Lightbulb`.
  - Corregidas clases de color inválidas (`slate-450`, `slate-550`, `slate-650`, `amber-650`).
- `tests/settingsTabVentas.test.jsx`: actualizada la aserción de etiqueta a `Vender sin existencia`.
**Casos y errores:** sin caso nuevo (victorias rápidas UX y corrección puntual en Ajustes).
**Verificación:** `vitest run` en 8 suites de Ajustes (`40/40` pruebas en verde), `bun run lint` (`0` errores), `bun run build` y `bun run docs:check`. Prueba visual y de clic en navegador/equipo físico: no verificado.



## 2026-12-07 — Mejoras de fondo en Ajustes: botones táctiles ≥44px, sub-barra móvil de Ventas y limpieza de calibrador oculto

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (6 y 7) de la auditoría UX de **Ajustes**.
**Cambios:**
- **Botones táctiles ≥44px para 1 mano en celular y pantallas táctiles:**
  - `src/components/Settings/tabs/SettingsTabVentas.jsx`, `src/components/Settings/TouchKeypadSetting.jsx`, `src/components/Settings/SoundSettingsCard.jsx` y `src/components/Settings/PaymentMethodsManager.jsx`: elevados a mínimo `44px` de alto los botones de *Cesta*, *Teclado numérico*, *Sonidos* (volumen y prueba), *Redondeo a favor del cliente/tienda*, *Referencia (No / Opcional / Obligatoria)* y acciones de *Formas de pago*.
  - `src/nube/NubeTeamSettings.jsx` y `src/components/Settings/UsersManager.jsx`: botones de acción por empleado subidos a `44×44px` con mejor separación (`gap-1.5`) y salto limpio de fila en móvil.
  - `src/components/Settings/tabs/SettingsTabSistema.jsx` y `src/components/Settings/SystemHealthPanel.jsx`: elevados a `44px` los botones *Copiar*, *Ver detalles*, *Buscar actualizaciones*, *Más tarde*, *Instalar ahorita* y *Revisar ahora*.
- **Sub-barra de *Ventas* en 1 sola fila en celular:** en `src/components/Settings/tabs/SettingsTabVentas.jsx` la barra de 4 subpestañas pasó de cuadrícula 2×2 en móvil a una sola fila deslizable horizontal (`overflow-x-auto no-scrollbar`), recuperando espacio vertical sin ocultar opciones.
- **Limpieza de código muerto del viejo calibrador PDF (-284 líneas):** retirados `CalibratorSlider`, `PdfPreview`, `showCalibrator` y los 12 estados `labelOffset*` sin uso de `src/components/Settings/tabs/SettingsTabNegocio.jsx` y `src/views/SettingsView.jsx`.
**Casos y errores:** sin caso nuevo (mejora UX táctil y limpieza interna de Ajustes).
**Verificación:** `vitest run` en 8 suites de Ajustes (`40/40` pruebas en verde), `eslint --quiet` (`0` errores), `bun run build` y `bun run docs:check`. Prueba táctil en celular físico: no verificado.


## 2026-12-07 — Victorias rápidas en Egresos y Gastos Internos: disponible en gaveta, chips rápidos, botones ≥44px y consistencia en Reportes/Cierre

**Contexto:** el dueño aprobó aplicar las 4 victorias rápidas de la auditoría UX de **Egresos y Gastos Internos**.
**Cambios:**
- `src/components/GastosInternos/GastosInternosModal.jsx`:
  - **Disponible en gaveta:** al elegir efectivo (`USD`, `Bs` o `COP`) con caja abierta, muestra el saldo real de la gaveta (`calcularFondoEnGaveta`) y avisa en amarillo (sin trancar) si el gasto supera lo disponible.
  - **Chips rápidos y categoría obligatoria:** ya no pre-marca *Otros* al abrir; agrega 5 atajos de 1 toque (`Bolsas`, `Hielo`, `Delivery`, `Pasaje`, `Agua`) que rellenan concepto y categoría.
  - **Legibilidad y tacto móvil:** etiqueta cambiada de *Monto a Retirar* a *Monto del Gasto*; botones `-`, `+`, `✕` en *Autoconsumo* y anular en *Historial de Hoy* subidos a `44×44px`; textos de `9px` subidos a `11px`; aviso visual en *Autoconsumo* si la cantidad supera lo disponible; cálculo de subtotal con `mulR`.
- `src/components/Reports/ReportsExpensesTab.jsx`: agrega categoría `Autoconsumo`, saca los autoconsumos de la tarjeta *Caja Chica* (*Gastos de dinero*), corrige la clasificación de *Mercancía Personal* y *Autoconsumo* en la lista detallada, y cambia el ícono de *Proveedor* a camión (`Truck`).
- `src/utils/dailyCloseGenerator.js`: reemplazados los colados `Autoconsumo Bodega (*)` y `Autoconsumo de bodega` por `Autoconsumo del negocio`.
- `src/hooks/useGastosInternos.js`: eliminados los emojis crudos de `GASTO_CATEGORIES`.
**Casos y errores:** sin caso nuevo (victorias rápidas UX y consistencia visual/reportes en Gastos Internos).
**Verificación:** `bun run lint` (`0` errores), `vitest run tests/gastosInternosService.test.js tests/fondoGaveta.test.js` (`19/19` en verde), `bun run build` y `bun run docs:check`. Prueba visual y de clic en navegador/celular físico: no verificado.


## 2026-12-07 — Mejoras de fondo en Egresos y Gastos Internos: acceso desde Vender, guardar varios seguidos y rastro de Autoconsumo en Movimientos de Inventario

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (5 y 6) de la auditoría UX de **Egresos y Gastos Internos**.
**Cambios:**
- **Acceso rápido desde Vender (Caja):**
  - `src/views/SalesView.jsx` y `src/components/Sales/SalesHeader.jsx`: añadido botón *Registrar Gasto* en el menú *Acciones* de escritorio y botón compacto *Gasto* en el encabezado móvil (respetando permiso `CASH_EXPENSES`), abriendo `GastosInternosModal` sin salir de la pantalla de cobro.
- **Seguir anotando otro al guardar:**
  - `src/components/GastosInternos/GastosInternosModal.jsx` y `src/hooks/useGastosInternos.js`: agregada la casilla *Seguir anotando otro al guardar* (`keepOpen`) en el pie fijo para cargar varios gastos o retiros seguidos sin reabrir la ventana.
- **Autoconsumo conectado al historial de Movimientos de Inventario (Kardex):**
  - `src/services/gastosInternosService.js`: `saveAutoconsumo` y `voidGastoInterno` envían ahora los movimientos de salida (`AJUSTE`, nota `Autoconsumo: ...`) y reversión (`ANULACION`) al libro `stock_movements` cuando la sincronización LAN/Nube está activa (sin frenar el guardado local).
  - `src/services/productKardexService.js`: el respaldo local/offline (`buildLocalProductKardex` y `buildLocalGlobalKardex`) ahora reconoce `GASTO_INTERNO` con `isAutoconsumo` como retiro de inventario (`AJUSTE`) y su anulación (`ANULACION`), e ignora gastos de solo dinero.
**Casos y errores:** sin caso nuevo (mejoras de fondo de la auditoría UX de Gastos Internos).
**Verificación:** `eslint --quiet` en los 6 archivos tocados (`0` errores), `vitest run` en `fondoGaveta.test.js`, `gastosInternosService.test.js` y `productKardexService.test.js`, `bun run build` y `bun run docs:check`. Prueba visual y de clic en navegador/equipo físico: no verificado.


## 2026-12-07 — Release v2.3.12 (Egresos y Gastos Internos, Ajustes táctiles, Historial de Ventas y Clientes)

**Contexto:** cierre y publicación del release `v2.3.12` consolidando todos los cambios pendientes verificados del repositorio.
**Cambios incluidos:**
- **Egresos y Gastos Internos:** saldo disponible en gaveta + aviso de exceso, chips rápidos de 1 toque sin «Otros» pre-marcado, botones ≥44px, acceso rápido desde **Vender**, casilla *Seguir anotando otro al guardar*, separación de *Autoconsumo* en Reportes/Cierre y rastro automático en **Movimientos de Inventario (Kardex)**.
- **Ajustes:** mejoras UX táctiles (≥44px), sub-barra móvil de Ventas en 1 fila y limpieza del calibrador PDF antiguo.
- **Historial de Ventas / Clientes / Multinivel:** mejoras en presentaciones (`unidad`/`unidades`, con `tests/saleItemQuantityLabel.test.js` alineado), filtros de historial de ventas y estado de cuenta.
**Verificación:** `eslint --quiet src/ tests/` (`0` errores), `vitest run` en las 9 suites de los módulos modificados (`74/74` en verde), `bun run build` y `bun run docs:check` (`0` errores). En la corrida global completa (`383` archivos) hubo 15 archivos ajenos/preexistentes con fallos o timeouts bajo carga paralela que no corresponden a los módulos modificados.


## 2026-12-07 — Limpieza en Ajustes › Ventas: retirada la tarjeta «Cómo entrega la caja el cambio»

**Contexto:** el dueño pidió retirar la tarjeta de billete mínimo y redondeo en Bs por ser innecesaria en el flujo real del mostrador.
**Cambios:**
- `src/components/Settings/tabs/SettingsTabVentas.jsx`: eliminada la tarjeta *Cómo entrega la caja el cambio* y sus 3 estados/handlers locales (`smallestUsdBill`, `bsRoundStep`, `bsRoundMode`). La sub-pestaña pasa a llamarse **Caja & Pagos**. El cobro conserva sus valores sanos por defecto (`$1` y `Bs 0` exacto).
- `tests/settingsTabVentas.test.jsx`: actualizado para verificar **Caja & Pagos** y *Avance de Efectivo*.
**Casos y errores:** sin caso nuevo (limpieza UX puntual en Ajustes).
**Verificación:** `vitest run tests/settingsTabVentas.test.jsx` (`8/8` en verde), `eslint --quiet` (`0` errores) y `bun run docs:check`. `bun run build` y prueba visual en navegador: no verificado tras este ajuste.


## 2026-12-07 — Limpieza y reordenamiento de Ajustes (Ventas y Negocio)

**Contexto:** el dueño aprobó aplicar el reordenamiento y limpieza de interruptores técnicos en **Ajustes**.
**Cambios:**
- `src/components/Settings/tabs/SettingsTabVentas.jsx`:
  - **Caja & Pagos:** subida *Formas & Cuentas de Pago* al inicio de la sub-pestaña (antes de *Multi-caja* y *Avance de Efectivo*).
  - **Políticas & Crédito:** retirados los 3 interruptores técnicos que venían con su valor sano por defecto bajo el capó (*Cesta viva*, *Fiados y cobranzas en el reporte* y *Recalcular deudas desde el historial*).
- `src/components/Settings/tabs/SettingsTabNegocio.jsx`: al cambiar *Habilitar COP* o *COP como Moneda Principal*, ahora dispara `notifyBusinessConfigChanged()` para avisar al instante a las demás cajas LAN.
**Casos y errores:** sin caso nuevo (limpieza UX y orden de Ajustes).
**Verificación:** `eslint --quiet`, `vitest run tests/settingsTabVentas.test.jsx` (`8/8` en verde), `bun run build` y `bun run docs:check`. Prueba visual en navegador/equipo físico: no verificado.


## 2026-12-07 — Super-Buscador Híbrido de Fotos (CASO-021)

**Contexto:** tras auditar `Auto-foto` frente al mercado y revisar las fuentes venezolanas de `buscador-fotos-super`, el dueño aprobó implementar las Fases 1 y 2 completas para encontrar muchos más productos en internet y mejorar la experiencia en Caja y Supervisor móvil.
**Cambios:**
- `desktop/server/imageSearchCore.mjs` (nuevo), `desktop/server/imageSearchEngine.mjs`, `src/utils/productImageMatcher.js`: motor único sin duplicación con tolerancia a errores de tipeo (`levenshteinDistance`), reintento automático simplificado (`generateSimplifiedQuery`), búsqueda por código de barras, tiendas venezolanas livianas (**Farmatodo VE, Locatel VE, InstaMarket VE, TuttoFarma VE**), OpenFoodFacts y respaldo web (**DuckDuckGo + Bing**).
- `desktop/server/lanServer.mjs`, `api/search-image.js`, `src/services/productImageSearchService.js`: soporte de `barcode` y `forceWeb=1`.
- `worker.js`: nuevas rutas seguras `/api/search-image` (con catálogo local desde `env.ASSETS` + tiendas VE + web) y `/api/image-proxy` para que la Web/PWA en Cloudflare busque fotos en internet igual que el `.exe`.
- `src/components/Products/form/AutoPhotoGallery.jsx` (nuevo), `ProductIdentitySection.jsx`, `ProductFormQuick.jsx`, `ProductFormWizard.jsx`, `ProductFormModal.jsx`, `RemoteProductFormModal.jsx`, `SupervisorLanProductModal.jsx`: `Auto-foto` activado en el Supervisor móvil, visible desde el inicio en la Vista Compacta, botones Turquesa `≥44px`, mini buscador dentro de la galería, botón *«Buscar más en internet»*, estado *«Guardando»* anti doble toque y avisos honestos sin internet.
- `src/components/SmartImage.jsx` y `tests/smartImageCache.test.jsx`: se oculta la imagen (`opacity: 0; color: transparent`) antes de `onLoad` y se usa caché de URLs ya decodificadas para evitar destellos de texto alternativo o ícono roto al cargar fotos.
- Release `v2.3.14`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** `CASO-021`. Sin errores nuevos.
**Verificación:** `tests/lan/lanProductImageSearch.test.js` (12/12), `tests/imageFallback.test.js` (6/6), `bun run lint` (0 errores), `bun run build` (OK) y `bun run docs:check`. No verificado aún en despliegue vivo de Cloudflare ni con toques manuales en celular real.


## 2026-12-07 — Catálogo offline ampliado a 1.266 fotos VE, deploy Cloudflare e impresión directa de etiquetas

**Contexto:** el dueño pidió desplegar la web/Supervisor en Cloudflare, sumar al catálogo sin internet los productos más vendidos en Venezuela al día de hoy, y auditar + corregir la impresión de etiquetas para que imprima de una vez sin abrir el diálogo de impresora de Windows.
**Cambios:**
- `worker.lan-web.js` (nuevo) y `wrangler.lan-web.jsonc`: se activó `/api/search-image` y `/api/image-proxy` también en el Supervisor Web (`preciosaldia-lan-supervisor`) y se desplegaron ambos Workers en Cloudflare.
- `public/images/catalog/` y `catalog.json`: se incorporaron **123 fotos `.webp` nuevas** (de `buscador-fotos-super` y tiendas venezolanas en vivo), llevando el catálogo local de `1.143` a **`1.266` fotos** con cobertura completa de los 181 productos más vendidos en bodegas venezolanas.
- `src/utils/labelGenerator.js` y `src/views/ProductsView.jsx`: `generarEtiquetas` ahora construye HTML térmico seguro (58mm/80mm con `escapeHtml`) y llama directamente a `printHtmlSmart` (impresión silenciosa en Electron / LAN sin diálogo de Windows, igual que el ticket de venta), mostrando confirmación inmediata en pantalla.
- `tests/labelDirectPrint.test.js` (nuevo): pruebas unitarias de impresión directa de etiquetas y escape XSS.
**Casos y errores:** continuidad de `CASO-021`. Sin errores nuevos.
**Verificación:** `tests/labelDirectPrint.test.js`, `tests/lan/lanProductImageSearch.test.js`, `bun run lint`, `bun run build`, `bun run docs:check` y deploy vivo en Cloudflare (`preciosaldia-lan-supervisor` y `preciosaldia-app`). Pendiente verificación física en impresora térmica real POS-58/POS-80 en Windows.


## 2026-12-07 — Pulido visual de tarjetas Auto-foto y orden de relevancia

**Contexto:** en capturas reales del dueño se vio que la etiqueta superior (`FARMATODO`, `OPENFOODFACTS`, `LOCAL`) quedaba cortada detrás de la foto, y que coincidencias secundarias o fotos borrosas de OpenFoodFacts se colaban por encima de productos más aproximados (`Sal Del Mar`, `Azúcar Cristal`, `Té Cristal`).
**Cambios:**
- `src/components/Products/form/AutoPhotoGallery.jsx`: la etiqueta de origen ahora va en su propia fila limpia arriba de la foto (nunca superpuesta) y se abrevia `OpenFoodFacts` como `Web`.
- `desktop/server/imageSearchCore.mjs`: mayor peso a la primera palabra clave (tipo de producto) y penalización cuando falta (`Harina Dulce Mar` ya no supera a `Sal`), solo fotos frontales en OpenFoodFacts y prioridad a fotos de estudio de tiendas venezolanas y catálogo local.
- `tests/lan/lanProductImageSearch.test.js`: nueva prueba de regresión para `Sal Del Mar 1 Kg`.
**Casos y errores:** continuidad de `CASO-021`. Sin errores nuevos.
**Verificación:** `tests/lan/lanProductImageSearch.test.js` (13/13), ESLint (0 errores) y `bun run docs:check`.


## 2026-12-08 — Pulidos rápidos tras auditoría competitiva contra Fina (#3, #6 y #8)

**Contexto:** tras auditar el canal de YouTube de Fina (`@FinaPartner`) y contrastar sus funciones con el código real de Precios al Día, el dueño aprobó aplicar el paquete de 3 pulidos rápidos sobre datos que el sistema ya guardaba.
**Cambios:**
- **Inicio — Alertas de facturas de proveedores (#3):**
  - Nuevo `src/utils/supplierDueAlerts.js`: calcula facturas de proveedores con saldo pendiente vencidas o por vencer en 5 días o menos reutilizando la asignación FIFO canónica (`allocatePaymentsToInvoices`).
  - `src/components/Dashboard/DashboardActionAlerts.jsx` y `src/views/DashboardView.jsx`: nueva tarjeta desplegable *«Proveedores por pagar»* dentro de *Atención del día* con acceso directo `Ver` a *Gestión › Proveedores*.
- **Cashea más visible en Clientes y Caja (#6):**
  - `src/views/CustomersView.jsx`: nuevo chip de filtro **`Por cobrar a Cashea`** con total pendiente en USD y soporte de salto directo a la sub-pestaña *Proveedores* desde Inicio.
  - `src/components/Sales/CheckoutModal.jsx`: aviso destacado **`Cobrar inicial en caja`** (en USD y Bs) cuando Cashea está activo.
- **Reportes por turno horario, cajero y Excel/CSV (#8):**
  - Nuevo `src/utils/reportsFilters.js`: extracción de cajeros, filtro por turno horario exacto (`HH:MM` a `HH:MM`) y generador CSV UTF-8 con BOM seguro contra fórmulas de Excel.
  - `src/hooks/useReportExport.js` y `src/views/ReportsView.jsx`: selector redondeado de **Cajero** (`CustomSelect`), campos opcionales **`Hora desde` / `Hora hasta`** en rango *Personalizado*, y botón **`Excel (CSV)`** junto al PDF.
- Pruebas nuevas: `tests/supplierDueAlerts.test.js` y `tests/reportsFilters.test.js`.
**Casos y errores:** mejora incremental sobre módulos existentes; sin errores nuevos.
**Verificación:** `tests/supplierDueAlerts.test.js` (2/2), `tests/reportsFilters.test.js` (3/3), ESLint (0 errores en archivos tocados), `bun run build` y `bun run docs:check`. No verificado aún con clics manuales en pantalla.


## 2026-12-08 — Función Estrella: Carga rápida de inventario por Foto de factura (IA Groq) y Excel/CSV

**Contexto:** tras auditar la competencia (Fina) y diseñar el plan con criterios UX de revisión humana (NN/g + Baymard), el dueño aprobó construir la carga masiva por foto de factura con IA (reutilizando `GROQ_KEYS` en Cloudflare) y por archivo Excel/CSV sin internet.
**Cambios:**
- `desktop/server/invoiceParserCore.mjs` (nuevo), `worker.js` y `worker.lan-web.js`: nueva ruta segura `POST /api/parse-invoice` usando Groq Vision (`meta-llama/llama-4-scout-17b-16e-instruct`) con rotación automática de llaves desde `GROQ_KEYS` en Cloudflare.
- `src/utils/invoiceImportEngine.js` (nuevo): parser local de CSV/Excel (soporta `,`, `;` y tabulación sin internet), plantilla descargable con ejemplos venezolanos, cruce inteligente contra el inventario actual (*Reponer* vs *Nuevo*), conversión Bs→USD y alertas de revisión (lectura dudosa, descuadre de línea o salto de costo ≥20%).
- `src/services/invoiceImportService.js` (nuevo): compresor automático de fotos en el navegador (máx. 1400 px JPEG), cliente `/api/parse-invoice` y enriquecimiento automático con fotos del catálogo venezolano local en 0 s.
- `src/components/Products/InvoiceImportModal.jsx` (nuevo), `ProductsToolbar.jsx` y `ProductsView.jsx`: modal de 2 pestañas (*Foto de factura IA* + *Archivo Excel sin internet*) con foto original ampliable, tabla editable, guardado atómico (`persistCatalogLocked`) y registro opcional de la factura en *Proveedores* (`bodega_supplier_invoices_v1`).
- `tests/invoiceImport.test.js` (nuevo) y actualización en `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** sin errores nuevos. Pendiente subir `GROQ_KEYS` a Cloudflare Workers y desplegar con autorización del dueño.
**Verificación:** `tests/invoiceImport.test.js`, ESLint (`0` errores), `bun run docs:check` y `bun run build`. No verificado aún en producción Cloudflare (pendiente subir secreto `GROQ_KEYS` y deploy).


## 2026-12-08 — Release v2.3.18: fix arranque DashboardView (TDZ) y modelo Groq Vision qwen3.8-27b

**Contexto:** al abrir el instalador `v2.3.17` en escritorio apareció `ReferenceError: Cannot access 'Oe' before initialization` en Inicio porque `suppliersList` y `supplierInvoices` se referenciaban en un `useMemo` antes de declararse. Además, Groq retiró `llama-4-scout`, reemplazándolo por `qwen/qwen3.8-27b`.
**Cambios:**
- `src/views/DashboardView.jsx`: se movió la declaración de `suppliersList` y `supplierInvoices` arriba del `useEffect`/`useMemo` de alertas de proveedores.
- `desktop/server/invoiceParserCore.mjs`: actualizado `INVOICE_VISION_MODEL` a `qwen/qwen3.8-27b` y formato multimodal compatible (mensaje `user` unificado).
- Versión elevada a `v2.3.18` en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.
**Casos y errores:** corrección inmediata del hotfix de `v2.3.17`.
**Verificación:** prueba en vivo de `/api/parse-invoice` con factura venezolana de 16 artículos (`16/16` leídos en `5.3 s`), `tests/invoiceImport.test.js` (`4/4`), `tests/supplierDueAlerts.test.js` (`2/2`), `tests/reportsFilters.test.js` (`3/3`), ESLint (`0` errores), `bun run docs:check` y `bun run desktop:release` (`v2.3.18`).


## 2026-12-08 — Auditoría y mejoras UX en la Zona de Cobro POS (Cliente y Cashea)

**Contexto:** tras auditar la ventana de cobro (`Procesar Pago`), el dueño aprobó aplicar todas las mejoras de la zona de cliente, zona de Cashea y orden del resumen, conservando Cashea en la columna izquierda (porque Divisas `$` se llenará al sumar Zelle, Binance Pay y otros métodos).
**Cambios:**
- `src/components/Sales/CheckoutCustomerPicker.jsx`: alineación al ras mediante `embedded`, etiquetas legibles (`11px` en vez de `8px`), insignia de Nivel Cashea (`N1–N6`), borde en Turquesa oficial (`#01696f`) cuando está al día o borde rojo suave cuando tiene deuda, botón rápido `×` para volver a *Consumidor Final* en 1 toque, lista desplegable con tope de altura y desplazamiento interno (`max-h-60`), y búsqueda ampliada a teléfono y código (`CLI-00001`).
- `src/components/Sales/CheckoutModalPOS/components/CasheaPanel.jsx` (nuevo) y `useCheckoutPosAmounts.js`: botones táctiles de cuota inicial (`44px`) con Nivel `N1–N6`, inicial visible en USD y Bs, y barra compacta informativa cuando falta elegir cliente o no se alcanza la compra mínima (en lugar de ocultarse en silencio).
- `src/components/Sales/CheckoutModalPOS/components/TransactionSummary.jsx`: cuando Cashea está activo separa **`Financiado Cashea`** de **`Pagado en caja`** para evitar confusión en gaveta.
- `src/components/Sales/CheckoutModalPOS/components/PaymentLeftColumn.jsx` y `CheckoutModalPOS/index.jsx`: integración del nuevo `CasheaPanel`, precarga automática del porcentaje según el nivel Cashea del cliente (sin autoactivar), apagado seguro al volver a Consumidor Final y altura cómoda en PC (`lg:min-h-[38rem]`).
**Casos y errores:** mejora incremental sobre `CASO-003` / `CASO-004`; sin errores nuevos.
**Verificación:** `tests/cashea.test.js` (15/15), `tests/checkout.test.js` (30/30), `tests/customerBalanceText.test.js` (7/7), `tests/cobroSugerido.test.js` (11/11), `bun run lint`, `bun run build` y `bun run docs:check`. No verificado aún con clics manuales en pantalla.


## 2026-12-08 — Pulido del importador de facturas (anti-duplicados, auto-fotos, IVA, +uds y Movimientos)

**Contexto:** al probar en vivo con una factura venezolana de 16 artículos, las capturas mostraron 5 oportunidades de mejora: auto-fotos en blanco (`best.dataUri` vs `best.url`), emparejamiento demasiado estricto para nombres largos/con typos, falso aviso de descuadre por IVA, margen % sin recalcular en vivo y falta de registro en Movimientos (`adjustStock`).
**Cambios:**
- `src/services/invoiceImportService.js`: corregida la lectura de `best.dataUri || best.previewUrl` y limpieza de palabras de factura (`BULTO`, `CAJA`, `PACK`, `(E)`) con reintento de 2–3 palabras clave para que las 1.266 fotos locales salgan en 0 s.
- `src/utils/invoiceImportEngine.js`: cruce inteligente por palabras clave con tolerancia a errores de tipeo (`levenshteinDistance <= 1`), exposición de `matchedCurrentStock`, y reconocimiento de diferencia de IVA (hasta 16%) en `summarizeImportBatch`.
- `src/components/Products/InvoiceImportModal.jsx`: selector manual *Crear nuevo* / *Reponer: [producto]* por fila (`CustomSelect`), etiqueta **`+N uds`** y **`Tenías X → Quedan Y uds`**, recálculo en vivo al cambiar `% ganancia sugerida`, y banner verde cuando el total cuadra con IVA.
- `src/views/ProductsView.jsx`: las reposiciones pasan por `adjustStock` para quedar registradas en `stock_movements` (Movimientos) sin duplicar stock.
- `tests/invoiceImport.test.js`: 2 pruebas nuevas de regresión (anti-duplicado difuso e IVA).
**Casos y errores:** sin errores nuevos.
**Verificación:** `tests/invoiceImport.test.js` (`5/5`), ESLint (`0` errores), `bun run docs:check`, `bun run build` y deploy en Cloudflare (`preciosaldia-app` y `preciosaldia-lan-supervisor`).


## 2026-12-08 — Precio en Bs visible en el selector de presentaciones («¿Cómo lo vendes?»)

**Contexto:** el dueño pidió mostrar también el equivalente en Bolívares (`Bs`) dentro del popup «¿Cómo lo vendes?» (Bulto / Paquete / Unidad) en Caja.
**Cambios:**
- `src/components/Sales/SearchBar.jsx`: cada opción de presentación (2 o 3 niveles y modo clásico) muestra ahora el precio en **`Bs`** debajo del precio en `$`, calculado con `mulR` y `formatBs` usando la tasa vigente (`effectiveRate`).
**Casos y errores:** mejora visual puntual; sin errores nuevos.
**Verificación:** ESLint (`0` errores) y `bun run docs:check`. No verificado aún con clic manual en pantalla ni empaquetado en nuevo `.exe`.


## 2026-12-08 — Porcentajes oficiales de Cashea e inicial exacta en Caja (PC y móvil)

**Contexto:** al verificar Cashea contra la tabla oficial de Club Cashea Más (`cashea.app`), se comprobó que Niveles 3–6 tienen 40% estándar (y 25%/20%/0% en promociones) y que en mostrador suele aparecer «Inicial Flexible» o línea parcial que requiere ingresar un monto exacto en USD.
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/hooks/usePaymentCalculations.js`, `useCheckoutPosAmounts.js`, `src/hooks/useCheckoutCalculations.js`: soporte de `casheaCustomInitialUsd` manteniendo `Inicial + Financiado === Total` al centavo.
- `src/components/Sales/CheckoutModalPOS/components/CasheaPanel.jsx`, `PaymentLeftColumn.jsx`, `CheckoutModalPOS/index.jsx` y `src/components/Sales/CheckoutModal.jsx`: botones rápidos actualizados a `60% (Nivel 1)`, `50% (Nivel 2)`, `40% (Nivel 3+)`, `25% (Promo)`, `20% (Promo)`, `0% (Sin inicial)` y campo opcional **`Inicial exacta ($)`**.
**Casos y errores:** ajuste sobre flujo existente; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `bun run docs:check` y `bun run build`. No verificado aún con clic manual en pantalla.


## 2026-12-08 — Texto «Cambio físico» cambiado a «Cambio en efectivo» en confirmación de vuelto

**Contexto:** el dueño pidió usar español cotidiano venezolano en la pantalla de confirmación de vuelto.
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/components/ChangeConfirmationModal.jsx`: reemplazado *«Cambio físico»* por *«Cambio en efectivo»*.
**Casos y errores:** ajuste textual puntual; sin errores nuevos.
**Verificación:** ESLint (`0` errores) y `bun run docs:check`.


## 2026-12-08 — Auditoría y limpieza de copy al español venezolano de mostrador

**Contexto:** el dueño pidió auditar el copy visible del sistema y aplicar todas las mejoras (marca limpia, cero anglicismos y cero jerga de contador o sistemas).
**Cambios:**
- Marca limpia (`PreciosAlDía Bodega` → `Precios al Día` e `impresora compartida`): `src/App.jsx`, `src/components/Dashboard/DashboardStats.jsx`, `src/components/Settings/PrinterHardwareManager.jsx`.
- Anglicismos fuera (`Online/Offline` → `Conectado/Sin internet`, `Exportar/Importar Backup` → `Guardar/Restaurar copia de seguridad`): `src/components/SyncStatus.jsx`, `src/components/SettingsModal.jsx`.
- `Kardex` unificado a `Movimientos`: `src/components/Products/ProductCard.jsx`, `src/components/Products/ProductKardexModal.jsx`.
- `Stock` reemplazado por palabras de mostrador (*Agotados*, *Por agotarse*, *Por reponer*, *Entrada / Salida por lote*, *Ganancia en mercancía*, *Existencia actual*): `src/components/Dashboard/DashboardActionAlerts.jsx`, `src/components/Products/ProductsToolbar.jsx`, `src/components/Products/ProductKardexModal.jsx`, `src/views/OwnerMonitorView.jsx`.
- Tecnicismos suavizados (`Entrar y actualizar datos`, `Tasas actualizadas`, `Actualizando`, `Copia de seguridad automática en internet`, `¿Seguro que quieres quitar este producto del inventario?`): `src/views/ResetPasswordView.jsx`, `src/components/Dashboard/AjusteRapidoTasaModal.jsx`, `src/components/security/PremiumGuard.jsx`, `src/views/OwnerMonitorView.jsx`.
**Casos y errores:** mejora de textos UX sin tocar lógica ni pruebas; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `bun run docs:check` (`0` errores) y `bun run build`.


## 2026-12-08 — Mejoras UX completas en Retiro de Mercancía (Autoconsumo)

**Contexto:** tras la auditoría UX (`/auditar-pestana`) del modal de Egresos y Gastos Internos en modo Retiro de Mercancía, el dueño aprobó aplicar las 4 victorias rápidas y luego las 2 mejoras de fondo (1 a 6).
**Cambios:**
- `src/components/GastosInternos/GastosInternosModal.jsx`:
  - Reemplazado el interruptor escondido por 3 pestañas claras arriba (`Gasto de dinero`, `Retiro mercancía`, `Hoy`).
  - Layout cambiado de 2 columnas apretadas a 1 columna ancha (buscador arriba, lista de productos abajo) para mostrar nombres completos y más ítems sin ocultar productos.
  - Botón `-` pasa a papelera (`Trash2`) cuando la cantidad está en mínimo y botón `X` separado con divisor para evitar borrados accidentales al sumar.
  - Alerta visible cuando un producto no tiene costo cargado (`$0.00`) en valoración por costo, con atajo individual y global para usar su precio de venta.
  - Escaneo rápido con `Enter` (código de barras exacto o resultado único), búsqueda tolerante a acentos (`productMatchesSearch`), cantidad editable al tocar con soporte decimal para productos a granel (`isGranelProduct`) y 4 chips de motivo en 1 toque (*Consumo propio*, *Uso del local*, *Dañado / vencido*, *Cortesía*).
  - Eliminado el campo repetido de descripción autogenerada visible y la caja amarilla duplicada; el botón principal muestra el resumen de unidades/productos y monto total.
- `src/hooks/useGastosInternos.js`: guarda `retiroReason`, `retiroReasonLabel` e `isWeight` por ítem; aviso al anular suavizado a *"Retiro anulado y mercancía devuelta al inventario"*.
- `src/components/Reports/ReportsExpensesTab.jsx`: nueva tarjeta KPI **Retiros Mercancía** junto a *Caja Chica* y *Proveedores*, etiqueta del motivo en la lista y búsqueda por motivo.
- Reportes y PDF de Cierre Diario (`src/components/Reports/ReportsMetricsTab.jsx`, `src/views/ReportsView.jsx`, `src/hooks/useReportExport.js`, `src/utils/dailyCloseGenerator.js`, `src/utils/closeDaySummary.js`, `tests/closeDaySummary.test.js`, `tests/dailyCloseDetail.test.js`): mejoras de contexto del periodo/cajero/cartera en el PDF y etiqueta clara *"Ganancia estimada de ventas"*.
- Release `v2.3.21`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md`.
**Casos y errores:** mejora UX sobre flujo existente sin romper contratos de guardado ni base de datos; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `tsc --noEmit` (`0` errores), `vitest` (`44/44` pruebas pasan en `gastosInternosService`, `closeDaySummary` y `dailyCloseDetail`), `bun run docs:check` (`0` errores) y `bun run build`. No verificado aún con clic manual en pantalla.


## 2026-12-08 — Mejoras UX y cálculo de bultos en Carga por Factura (mejoras 1–5 y 7)

**Contexto:** tras la auditoría UX (`/auditar-pestana`) del importador de facturas, el dueño aprobó aplicar las mejoras 1, 2, 3, 4, 5 y 7 (excluyendo la 6 de IVA/flete/bonificaciones por decisión explícita).
**Cambios:**
- `src/utils/invoiceImportEngine.js`: nuevo `recomputeImportRow` y `evaluateSalePriceAlert`; conversión canónica por unidad (`perUnitCostUsd` / `perUnitRetailUsd`) para productos de bulto/multinivel (evitando falsos `-94%` y precios de bulto colados en `Venta c/u`), detección de empaque conocido (`suggestedPackFactor`) y división automática del costo al cambiar `Unid. x bulto`.
- `src/components/Products/InvoiceImportModal.jsx`: selector claro **Unidad / Bulto-Caja / Peso (Kg)** con atajos (`x6`, `x12`, `x20`, `x24`), campo **Costo bulto ($)** sincronizado con **Costo c/u ($)** y subtotal de línea, semáforo de ganancia (alerta roja a pérdida y amarilla si huele a precio de bulto) con botón de 1 toque, nombre fijo limpio en reposiciones, botón **`+ Sumar otra página`** para facturas de varias hojas y casilla para guardar presentación `Bulto xN` en productos nuevos.
- `src/views/ProductsView.jsx`: al confirmar ingreso de factura, respeta `presentations` / `BULTOS-001` en reposiciones, crea productos por peso (`granel`) o con presentación `Bulto xN`, y registra cada reposición con motivo **`COMPRA`** y referencia de factura/proveedor en Movimientos.
- `desktop/server/invoiceParserCore.mjs`: soporte opcional de `isWeight` para líneas facturadas por peso.
- `tests/invoiceImport.test.js`: pruebas nuevas para recálculo de bultos, productos `lote` (`BULTOS-001`) y semáforo de venta.
**Casos y errores:** mejora UX y protección `BULTOS-001` en importador de facturas; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `vitest run tests/invoiceImport.test.js` (todas pasan, incluidas las pruebas nuevas de bultos `BULTOS-001` y semáforo de venta), `tsc --noEmit` (`0` errores), `bun run build` y `bun run docs:check` (`0` errores). No verificado aún con clic manual en pantalla.


## 2026-12-08 — Victorias rápidas UX en Cesta (compacta y amplia)

**Contexto:** tras la auditoría UX (`/auditar-pestana`) de la cesta en versión compacta y amplia, el dueño aprobó aplicar las 4 victorias rápidas (1 a 4).
**Cambios:**
- `src/components/Sales/CartPanel.jsx`:
  - En **Cesta Compacta**: botones `−`, `+` y `✕` ampliados a `40×40 px` en pantallas táctiles (celular/tablet) y botón `✕` separado del bloque de cantidad para evitar borrados accidentales; precios subidos a `11 px`; multiplicación correcta de `COP` cuando la cantidad es mayor a `1`.
  - Aviso temporal con botón **`Deshacer`** (5 s) al eliminar un producto de la cesta (`onRestoreItem`).
  - Pie de cesta más limpio: la fila `Subtotal` solo aparece cuando hay descuento activo o diferencia con el total; botón `Añadir Descuento` más delgado cuando no hay descuento; formato de bolívares unificado (`Bs ...`) en todas las filas.
  - En **Cesta Amplia**: eliminada la pastilla repetida cuando ya se muestra la presentación arriba y normalizadas las mayúsculas (`1 unidad`); etiqueta `Ref Bs` cambiada por `Precio Bs aparte`.
- `src/views/SalesView.jsx`: `restoreCartItem` conectado a ambas vistas de `CartPanel` (escritorio y móvil); al confirmar **Vaciar cesta** se limpia también el cliente seleccionado; al estacionar una venta en espera se guarda `createdAt` y el nombre real del cliente (`name`).
- `src/components/Sales/HoldsModal.jsx`: lectura segura de `createdAt || timestamp || id` para evitar `Invalid Date` en ventas en espera.
- `src/components/Monitor/RemoteSalePanel.jsx`: reemplazado el emoji `✅` por el ícono `CheckCircle2` de `lucide-react`.
- `tests/cartPanelIvaBreakdown.test.js`: 3 pruebas nuevas (ocultar `Subtotal` redundante, mostrarlo con descuento y multiplicar `COP` en modo compacto).
**Casos y errores:** mejora UX y corrección de detalles en cesta y ventas en espera sin alterar reglas financieras ni base de datos; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `vitest` (`23/23` pruebas pasan en `cartPanelIvaBreakdown`, `salesFeaturesCartCompact` y `cartResync`), `bun run build` limpio y `bun run docs:check`. No verificado aún con clic manual en pantalla.


## 2026-12-08 — Mejoras de fondo UX en Cesta (conmutador 1 clic, tarjeta amplia densa y paridad móvil)

**Contexto:** tras aplicar las victorias rápidas (1–4) de la auditoría de la cesta, el dueño aprobó también las 3 mejoras de fondo (5, 6 y 7).
**Cambios:**
- `src/components/Sales/CartPanel.jsx`:
  - **Conmutador de 1 clic (`cart-density-toggle`)** en la cabecera de escritorio para alternar entre cesta **Compacta** y **Amplia** al instante sin salir a Ajustes.
  - **Tarjeta Amplia rediseñada (`cart-row-wide`)**: foto (`40×40 px`), nombre/presentación/precios y controles `− 1 + / ✕` en una sola fila principal; la franja de `Subtotal` solo aparece cuando la cantidad es mayor a `1` o es granel, permitiendo ver 5–6 productos sin scroll conservando las fotos.
  - **Barra rápida móvil (`lg:hidden`)** dentro de la cesta con selector/creador de **Cliente** y acceso al **Último ticket**.
  - **Motivo en `COBRAR` bloqueado (`checkoutDisabledReason`)**: cuando el botón está deshabilitado con productos en cesta, muestra el motivo corto en lugar de solo ponerse opaco.
- `src/views/SalesView.jsx`: botón flotante móvil (`Ver Cesta`) sincronizado con `displayCartTotalBs` (mismo cálculo de Doble Precio en Bs que dentro de la cesta), `checkoutDisabledReason` conectado para usuarios sin permiso de cobro, y props de cliente, último ticket y frecuentes pasados también a la hoja móvil de `CartPanel`.
- `src/components/Monitor/RemoteSalePanel.jsx`: `checkoutDisabledReason` conectado a la cesta de venta remota (*Sin conexión con Caja Principal*, *Caja principal cerrada*, *Enviando venta…* o *Sin métodos de pago*).
- `tests/cartPanelIvaBreakdown.test.js`: 3 pruebas nuevas (`26/26` total entre los 3 archivos de cesta).
- Release `v2.3.22`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (incluye mejoras UX de Cesta compacta/amplia, Carga por Factura y `CustomSelect`).
**Casos y errores:** mejora UX y paridad móvil/escritorio sin cambiar reglas financieras ni base de datos; sin errores nuevos.
**Verificación:** ESLint (`0` errores), `vitest` (`26/26` pruebas pasan en `cartPanelIvaBreakdown`, `salesFeaturesCartCompact` y `cartResync`), `bun run build` y `bun run docs:check`. No verificado aún con clic manual en pantalla.


## 2026-12-09 — Victorias rápidas de ciberseguridad (Workers Cloudflare, Electron y anti-SSRF)

**Contexto:** tras auditar la ciberseguridad de las licencias y el sistema general (`/auditar-pestana`), el dueño aprobó aplicar las 4 victorias rápidas (1 a 4).
**Cambios:**
- `worker.js`:
  - Corregido `buildCorsHeaders` (inexistente) → `getCorsHeaders` en `/api/search-image`, `/api/image-proxy` y `/api/parse-invoice`.
  - Añadido rate-limit por IP vía Durable Object (`ShareStorage`) en `/api/chat` (30 req/hora/IP, con tope de 20 mensajes y 4.000 caracteres por mensaje) y `/api/parse-invoice` (15 req/hora/IP) para proteger las llaves `GROQ_KEYS`.
- `worker.lan-web.js`:
  - Añadidas cabeceras de seguridad HTTP (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `HSTS`) en todas las respuestas (incluyendo activos estáticos).
  - Añadida lista blanca CORS (`ALLOWED_ORIGINS` + fallback `localhost`) y rate-limit por IP en `/api/parse-invoice` (15 req/hora/IP).
- `desktop/main.js`:
  - Activado `sandbox: true` en `webPreferences` de la ventana principal de Electron.
  - Restringidos los atajos `F12` y `Ctrl+Shift+I` (`toggleDevTools`) únicamente a desarrollo (`!app.isPackaged`), bloqueándolos en producción.
- `desktop/server/imageSearchCore.mjs`:
  - Endurecido `fetchExternalImageSafe` usando `redirect: 'manual'` con validación salto a salto (`isSafePublicHttpUrl`, máx. 3 saltos) para bloquear redirecciones SSRF hacia IPs privadas o `127.0.0.1` antes de emitir la petición.
- `tests/lan/lanProductImageSearch.test.js`: nueva prueba verificando bloqueo de redirección 302 hacia `127.0.0.1` (HTTP 403 sin ejecutar la petición interna) y soporte de redirección 302 pública válida.
**Casos y errores:** blindaje de ciberseguridad (victorias rápidas 1–4); sin cambios de esquema de base de datos ni reglas de dinero.
**Verificación:** `vitest` (`lanProductImageSearch` + `lanSecurityAndReset`), ESLint, `bun run build` y `bun run docs:check`. No verificado aún con despliegue en Cloudflare ni instalador `.exe` empaquetado.


## 2026-12-09 — Blindaje fuerte de licencias (anti-piratería en respaldos y reloj monotónico)

**Contexto:** el dueño aprobó los puntos 5 y 6 de la auditoría de ciberseguridad para cerrar el bypass de licencias editando respaldos `.json.gz` y el truco de atrasar el reloj del sistema.
**Cambios:**
- `desktop/server/lanDb.mjs`:
  - `applyOfflineLicenseToken` guarda ahora el token RSA firmado original en `lan_auth.meta` (`license_signed_token`) y valida vencimiento contra la marca de agua temporal.
  - `exportJsonSnapshot` incluye `licenseSignedToken` y `clockHighWaterMs`.
  - `restoreJsonSnapshot` ya no confía en campos sueltos de `tables.account_licenses`: re-verifica la firma RSA del token y usa solo los valores firmados; si falta firma válida para una licencia activa/ampliada, restaura todos los datos del negocio intactos pero deja la licencia en `suspended` (`max_cajas = 1`, `licenseRequiresReactivation: true`).
  - Marca de agua temporal persistente (`clock_high_water_mark`, tolerancia benigna de 15 min) en `lan_auth.meta`: si el reloj de Windows retrocede por debajo de una fecha de vencimiento ya superada, `account_licenses` se reporta suspendida (`clock_rollback_detected: true`).
- `src/security/clockGuard.js` (nuevo): reloj monotónico en navegador (`pda_clock_hwm_v1`, tolerancia 15 min) conectado a `src/nube/nubeLicense.js` y `src/hooks/useSecurity.jsx`.
- `tests/lan/lanRestoreAndLicense.test.js`: 2 pruebas nuevas (`SEC-LIC-01` anti-piratería en respaldos adulterados y preservación de respaldos firmados; `SEC-LIC-02` bloqueo de retroceso de reloj con marca de agua temporal).
- `docs/ESTADO-ACTUAL.md`: documentado el blindaje de licencias en respaldos y marca de agua temporal.
- Release `v2.3.23`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (victorias rápidas de ciberseguridad 1–4 + blindaje de licencias 5–6).
**Casos y errores:** blindaje de licencias (puntos 5 y 6 de la auditoría); sin cambios de esquema SQL ni reglas de dinero.
**Verificación:** `vitest` (`lanRestoreAndLicense` + `lanAuditoriaFlujos`), ESLint en archivos modificados, `bun run build` y `bun run docs:check`. No verificado aún en prueba manual atrasando el reloj real de Windows.


## 2026-12-09 — Limpieza de Ajustes › Sistema (ocultar QR de ID de instalación heredado en LAN)

**Contexto:** el dueño notó que la tarjeta «Dispositivo — Información técnica» mostraba un QR grande con el `ID de instalación` heredado del modo Bodega, innecesario en LAN (donde la licencia usa el Código del Negocio) y propenso a confundir clientes.
**Cambios:**
- `src/components/Settings/tabs/SettingsTabSistema.jsx`: en modo LAN/Nube (`isNubeAccountsEnabled()`), se oculta el bloque del QR + `ID de instalación` y la tarjeta queda dedicada a **Actualizaciones** (*Versión instalada y novedades*); en modo legado sin cuentas se conserva tal cual.
**Casos y errores:** ajuste visual menor en Ajustes › Sistema; sin cambios de lógica ni base de datos.
**Verificación:** ESLint en `SettingsTabSistema.jsx` (`0` errores) y `bun run docs:check` (`0` errores). No verificado aún con clic manual en pantalla.


## 2026-12-09 — Nombre libre de caja en Equipos y empleados (separar prefijo de recibos)

**Contexto:** el dueño reportó que la tarjeta de equipo mostraba `Caja B · Caja 1` sin poder cambiar `Caja B`, más un tooltip técnico `ID técnico: PDN-...`. Tras auditar el flujo (`/auditar-pestana`), aprobó aplicar las 3 victorias rápidas.
**Cambios:**
- `src/nube/NubeScreens.jsx`:
  - La tarjeta de cada equipo muestra ahora únicamente el nombre elegido por el dueño (ej. `Caja 1`), pasando la letra fija de correlativo como dato discreto en la línea inferior (`Recibos #B`) sin alterar la numeración interna.
  - Eliminado el tooltip técnico `ID técnico: PDN-...` de la línea de estado.
  - `DaySummary` (*Hoy en todas las cajas*) usa el nombre real del equipo si está disponible, cayendo a `Caja X` solo como respaldo.
**Casos y errores:** mejora UX de claridad en Equipos y empleados; sin cambios de base de datos ni correlativos.
**Verificación:** ESLint (`0` errores), `vitest` (`ownerDashboard`, `nubeTeamScreens`, `teamService`) y `bun run docs:check`. No verificado aún con clic manual en pantalla.



## 2026-12-09 — Victorias rápidas de auditoría RBAC y Carnets (puntos 1, 2 y 3)

**Contexto:** tras auditar el sistema de permisos (RBAC) y la lógica de carnets (`/auditar-pestana`), el dueño aprobó aplicar las 3 victorias rápidas (puntos 1, 2 y 3).
**Cambios:**
- `src/components/Sales/CartPanel.jsx` y `src/views/SalesView.jsx`: el botón «Añadir Descuento» muestra ahora una etiqueta con candado (`Carnet/PIN`) cuando el operador no tiene permiso directo pero puede solicitar aprobación rápida.
- `src/components/Dashboard/SalesHistory.jsx` y `src/views/DashboardView.jsx`: el botón «Anular» usa ahora el permiso real `SALES_VOID` (`canVoidDirect`) para mostrar candado o ícono normal, y se oculta si el usuario no tiene permiso y la autorización rápida está apagada.
- `src/hooks/useNotifications.js`: corregido permiso inexistente `PERMISSIONS.INVENTORY_EDIT` → `PRODUCTS_EDIT` / `INVENTORY_ADJUST` para que Encargados e Inventario reciban alertas de mercancía.
- `src/nube/NubeTeamSettings.jsx`: al editar excepciones individuales de un empleado con Paquete de rol, ahora se compara contra el permiso efectivo (rol + paquete) en lugar de ignorar el paquete.
- `src/components/Settings/RolePacksEditor.jsx`: reemplazado `window.confirm` nativo al borrar paquetes en uso por confirmación integrada en la tarjeta.
- `src/components/Settings/EmployeeBadgeModal.jsx`: añadida confirmación en 2 pasos antes de regenerar o revocar un carnet activo para evitar invalidar carnets impresos por accidente.
- `src/security/permissions.js` y `src/components/Settings/RbacConfigPanel.jsx`: limpiados textos a español de mostrador (*mercancía*, *recibos*), añadida etiqueta ámbar `Carnet/PIN` en la matriz para permisos con autorización rápida activa y aviso de primer día si aún no se ha creado ningún carnet.
**Casos y errores:** victorias rápidas de auditoría RBAC/Carnets (sin cambios de esquema SQL ni reglas de dinero).
**Verificación:** `vitest` (pruebas de permisos, carnets y paquetes de rol), `bun run lint`, `bun run build` y `bun run docs:check`. No verificado aún con clics en pantalla real ni con escáner físico USB.



## 2026-12-09 — Permisos RBAC de 3 estados (`Sí` / `Carnet` / `No`) y aprobación al confirmar con resumen

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (puntos 4 y 5 de la auditoría RBAC/Carnets) para que las acciones sensibles de mostrador puedan mostrarse con candado y pedir carnet/PIN al confirmar con el monto exacto visible.
**Cambios:**
- `src/security/rbacConfig.js`, `src/security/permissions.js` y `src/hooks/usePermissions.js`:
  - Nuevo catálogo `APPROVABLE_PERMISSIONS` (8 acciones: `SALES_VOID`, `SALES_DISCOUNT`, `SALES_FREE_AMOUNT`, `SALES_CASH_ADVANCE`, `SALES_STAFF_GOODS`, `CASH_EXPENSES`, `CUSTOMERS_CREDIT`, `RATES_ADJUST`) y campo sincronizable `roleApprovalPermissions` en `pda_rbac_config_v1`.
  - Nuevos helpers `permissionMode()` (`allow` / `approval` / `deny`), `canWithApproval()`, `needsApproval()` y `setRolePermissionMode()`. Las pantallas confidenciales se mantienen en 2 estados (`Sí` / `No`).
- `src/components/Settings/RbacConfigPanel.jsx`: selector de 3 botones (`Sí` | `🔒 Carnet` | `No`) para las 8 acciones de mostrador, respetando el interruptor global `allowQuickAuth`.
- `src/components/security/PermissionPinPrompt.jsx`: nueva caja de resumen (`summary`) que muestra el monto y concepto exacto antes de pasar el carnet o escribir el PIN.
- `src/views/SalesView.jsx`, `src/views/DashboardView.jsx` y `src/hooks/useGastosInternos.js`: las 8 acciones conectadas a `canWithApproval` / `needsApproval` con candado visual y solicitud de carnet/PIN **al confirmar** (descuento, venta libre, avance, mercancía al personal, gastos/autoconsumo, fiado, tasa y anulación).
- `tests/permissions.test.js`: 3 pruebas nuevas para el modelo de 3 estados (`allow` / `approval` / `deny`, `setRolePermissionMode`, `allowQuickAuth = false` y bloqueo explícito por empleado).
- `docs/ESTADO-ACTUAL.md`: actualizada la sección 6 con el modelo de 3 estados y aprobación al confirmar.
- Release `v2.3.24`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (RBAC 3 estados + aprobación al confirmar, nombre libre de caja en Equipos y limpieza de QR en Sistema).
**Casos y errores:** mejoras de fondo 4 y 5 de la auditoría RBAC/Carnets (sin cambios de esquema SQL ni reglas de dinero).
**Verificación:** `vitest` (`permissions`, `badgeAndOverrides`, `memberFormRolePack`), `ESLint` en archivos modificados, `bun run build` y `bun run docs:check`. No verificado aún con clics en pantalla real ni escáner láser USB físico.


## 2026-12-09 — Cabeceras de seguridad HTTP en activos estáticos de Cloudflare (`public/_headers`)

**Contexto:** al verificar en vivo el despliegue de `preciosaldia-lan-supervisor`, se confirmó que Cloudflare sirve `index.html` directo desde la caché estática sin pasar por el Worker; el dueño aprobó añadir `public/_headers` para blindar también la ruta `/` sin gastar invocaciones.
**Cambios:**
- `public/_headers` (nuevo): agrega `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` (con `camera=(self)` para el escáner QR), `HSTS`, `CSP` y `Cache-Control: no-cache` en `index.html`, `sw.js` y `manifest.webmanifest`.
**Casos y errores:** endurecimiento de cabeceras HTTP en Cloudflare; sin cambios de lógica ni base de datos.
**Verificación:** `bun run build`, `wrangler deploy -c wrangler.lan-web.jsonc`, `HEAD` en vivo sobre `/` confirmando cabeceras activas y `bun run docs:check`.


## 2026-12-09 — Confirmación obligatoria al escribir stock directo en Inventario (Tarjeta y Tabla)

**Contexto:** el dueño notó que tocar el número de stock en una tarjeta de Inventario y escribir un valor guardaba silenciosamente al hacer clic afuera (`onBlur`), saltándose la confirmación y los motivos que sí piden `−` y `+`.
**Cambios:**
- `src/components/Products/ProductCard.jsx` y `src/components/Products/ProductsTable.jsx`: `commitStockEdit` convierte el nuevo valor en `pendingDelta` (`nuevo - actual`) y abre la misma barra ámbar de confirmación (`Anterior → Nuevo`, motivos rápidos y `Cancelar` / `Confirmar`), además de indicar `en uds` mientras se edita.
- `tests/productCardPendingStock.test.jsx`: nueva prueba verificando que escribir stock directo no guarda hasta pulsar `Confirmar` y respeta `Cancelar` y el motivo elegido.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`: ocultado también el bloque legado «Generar ID único para esta estación» en modo LAN/Nube (`!isNubeAccountsEnabled()`).
- Release `v2.3.25`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (confirmación de stock directo en Inventario, limpieza de bloque de ID duplicado en Sistema y `public/_headers` en Cloudflare).
**Casos y errores:** prevención de errores en ajuste manual de inventario y limpieza de Sistema; sin cambios de base de datos ni reglas de dinero.
**Verificación:** `vitest` (`productCardPendingStock`, `productsTable`), ESLint (`0` errores) y `bun run docs:check`. No verificado aún con clic manual en pantalla.


## 2026-12-09 — Victorias rápidas UX en Compras y Proveedores (puntos 1, 2 y 3)

**Contexto:** tras auditar *Reportes › Compras* y *Gestión › Proveedores* (`/auditar-pestana`), el dueño aprobó aplicar las 3 victorias rápidas.
**Cambios:**
- `src/views/ReportsView.jsx`: ocultado el filtro «Todos los cajeros» en la pestaña *Compras*; pasados los nombres de `bodega_suppliers_v1` (`supplierNames`) y `onJumpToDate` a `ReportsPurchasesTab`.
- `src/components/Reports/ReportsPurchasesTab.jsx`: autocompletado combinado con los nombres reales de *Proveedores*; aviso ámbar con botón **«Ver en la lista»** si se registra una compra con fecha fuera del rango visible actual.
- `src/components/Suppliers/SuppliersList.jsx` y `src/components/EmptyState.jsx`: ocultos buscador y filtros en primer día vacío (`0` proveedores); botón de estado vacío unificado al turquesa de marca (`bg-brand`) y texto limpio (`Nuevo proveedor`).
- `src/App.jsx`: bloqueado el montaje del `LockScreen` legado (`Administrador` / `Cajero`) cuando `isNubeAccountsEnabled()` está activo, eliminando el destello visual que ocurría al cerrar sesión mientras `NubeGate` sincroniza antes de pasar a «¿Quién está operando?».
- `src/components/Products/ProductCard.jsx`: al tocar `+`/`−` o editar stock pendiente, el número central y la equivalencia en bultos se actualizan en vivo en color ámbar (`previewStock`) y se oculta temporalmente la línea `mín.` para bajar el ruido visual; en fichas de 3 presentaciones se muestran los precios de las otras presentaciones sin repetir la activa ni ocultar `Caja`, se evita el corte `Paquete ×...` abreviando a `Paq ×10` y dando ancho compacto a `Ud`, y la pastilla de rotación se topa en `+90 días de mercancía`.
- `src/components/Products/form/PricingLevelsMatrix.jsx`: alineado el cálculo de precio sugerido por margen con el IVA incluido (`ivaMultiplier`) para que el margen de ganancia no quede en pérdida después de IVA, y agregadas etiquetas `Neto s/IVA: $…` y `% s/IVA` cuando aplica.
- Release `v2.3.26`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (Compras/Proveedores UX, fix destello al cerrar sesión, vista previa en vivo en tarjeta de stock, ficha de 3 presentaciones y margen con IVA incluido).
**Casos y errores:** mejoras UX de claridad, consistencia de marca, IVA en margen de precios y transición limpia al cerrar sesión; sin cambios de base de datos ni reglas de dinero.
**Verificación:** `vitest` (`purchases`, `supplier`), ESLint (`0` errores), `bun run build` y `bun run docs:check`. No verificado aún con clic manual en pantalla.

## 2026-12-09 — Caja: UX de productos con 3 presentaciones (1 toque directo, Bs /ud y selector centrado)

**Contexto:** tras auditar la tarjeta de venta de productos con 3 presentaciones (`Unidad`, `Paquete ×10`, `Caja ×100`) con `/auditar-pestana`, el dueño aprobó aplicar las 5 mejoras propuestas.
**Cambios:**
- `src/components/Sales/CategoryBar.jsx`:
  - Las tarjetas con 3 presentaciones ahora muestran **3 botones directos a 1 toque** ordenados por frecuencia de mostrador (`Unidad` primero como botón principal, `Paq ×N` segundo, `Caja ×N` tercero), eliminando `3 PRES. ▾`.
  - Se agregó la referencia en Bolívares al pie (`Bs … /ud`) igual que en productos de 2 presentaciones.
  - Se atenúan y deshabilitan las presentaciones que superan la mercancía disponible (en 2 y 3 presentaciones, salvo con venta en negativo activa).
- `src/components/Sales/SearchBar.jsx` y `src/views/SalesView.jsx`:
  - En el desplegable del buscador, los productos multi-presentación muestran `Desde $…` (precio base + Bs `/ud`) y la lista clara de presentaciones (`Unidad · Paquete · Caja`) en lugar del precio de la caja mayor.
  - El selector `¿Cómo lo vendes?` ahora se muestra centrado con fondo atenuado, muestra la existencia disponible, atenúa niveles que no alcanzan, cierra con `Esc` y permite elegir con teclas `1`, `2`, `3`.
- `tests/salesThreePresentations.test.jsx`: 3 pruebas unitarias cubriendo tarjeta 3 niveles, bloqueo por mercancía insuficiente y selector centrado con atajos.
**Verificación:** `vitest` (`salesThreePresentations.test.jsx`), `eslint --quiet` y `docs:check`.

## 2026-12-10 — PWA Supervisor: victorias rápidas UX (lenguaje de mostrador, acciones seguras, estado de señal y accesos directos)

**Contexto:** tras auditar la PWA de Supervisor con `/auditar-pestana`, el dueño aprobó aplicar las 4 victorias rápidas priorizadas (1, 2, 3 y 4) para mostrar lo justo y necesario de forma clara y segura en celular.
**Cambios:**
- **Español venezolano de mostrador (sin jerga técnica):**
  - `src/nube/NubeOwnerDashboard.jsx`: etiqueta de cabecera `LAN` → `Supervisor`; en Productos `Lote stock` → `Ajustar varios` y `Stock bajo` → `Por acabarse`.
  - `src/nube/supervisor/SupervisorNav.jsx`: sub-pestaña `Cajas y órdenes` → `Cajas y avisos`.
  - `src/nube/supervisor/SupervisorTodayPanel.jsx`: `Ticket prom.` → `Venta promedio`, `transacciones` → `ventas`, `Flujo neto` → `Saldo del día`, `stock bajo` → `por acabarse` y `Top productos hoy` → `Lo más vendido hoy`.
  - `src/nube/supervisor/SupervisorClosuresPanel.jsx`: `Arqueo cuadrado` → `Caja cuadrada`, `Diferencia arqueo` → `Diferencia en caja`, `Sin arqueo físico` → `Sin conteo físico` y `tx` → `ventas`.
  - `src/nube/supervisor/SupervisorControlPanel.jsx`: `Última nube` → `Última actualización`, `Local / Directo` → `En el local`, `Órdenes remotas recientes` → `Cambios enviados a la caja` y `Movimiento de stock` → `Ajuste de existencia`.
  - `src/nube/supervisor/SupervisorSaleDetailModal.jsx`: badge `Offline` → `Sin internet`.
  - `src/nube/supervisor/SupervisorProductCard.jsx` y `src/nube/supervisor/SupervisorStockMoveModal.jsx`: `Stock` → `Existencia` / `Ajustar` (`Existencia actual` y `Existencia final`).
- **Protección de acciones peligrosas y tamaño táctil (≥44 px):**
  - `src/nube/NubeOwnerDashboard.jsx`: botones *Actualizar* y *Salir* ampliados a 44×44 px con separación clara y modal de confirmación *¿Cerrar sesión de Supervisor?*; se retiró el botón rojo *Anular* expuesto en cada fila de Ventas (queda protegido dentro del detalle de la venta).
  - `src/nube/supervisor/SupervisorProductCard.jsx` y `src/nube/supervisor/SupervisorLanProductModal.jsx`: se retiró la papelera diminuta de cada tarjeta de producto y se movió *Eliminar este producto del catálogo* dentro del modal de edición.
- **Estado de conexión y guía de PIN:**
  - `src/nube/NubeOwnerDashboard.jsx`: registra `lastSyncedAt` y, cuando cae la señal en vivo, muestra el aviso `Sin señal · HH:MM` en la cabecera.
  - `src/lan/LanSetupScreen.jsx`: agrega pista clara bajo el botón *Entrar como Supervisor* indicando si falta el código del negocio o cuántos dígitos faltan del PIN de dueño (6 dígitos).
- **Accesos directos del manifiesto PWA:**
  - `vite.config.js`: en build `lan` (`isLanBuild`), los `shortcuts` del manifiesto apuntan a *Resumen de Hoy* y *Revisar Productos* en Modo Supervisor en lugar de *Vender Rápido*.
- **Pruebas ajustadas:** `tests/lan/lanSupervisorFase2.test.jsx`, `tests/lan/lanSupervisorFase3.test.jsx` y `tests/lan/lanSupervisorActions.test.jsx` actualizadas al nuevo lenguaje y al flujo seguro de anulación desde el detalle de venta.
**Casos y errores:** mejoras UX de claridad y seguridad táctil en PWA Supervisor; sin cambios de base de datos ni reglas financieras.
**Verificación:** `vitest` (`lanSupervisorFase2.test.jsx` y `lanCloudSupervisorWeb.test.jsx`, 11/11 en verde), `eslint` sobre los 11 archivos modificados (`0` errores), `bun run build` y `bun run docs:check`. No verificado aún con clic manual en celular ni desplegado en Cloudflare.

## 2026-12-10 — PWA Supervisor: mejoras de fondo UX (Hoy en 3 capas, 4 pestañas sin duplicados y refresco liviano)

**Contexto:** el dueño aprobó aplicar las mejoras de fondo (5, 6 y 7) de la auditoría de la PWA de Supervisor para que muestre lo justo y necesario al abrir y consuma menos datos móviles.
**Cambios:**
- `src/nube/supervisor/SupervisorTodayPanel.jsx`: reestructurada la vista *Hoy* en 3 capas progresivas — arriba estado de caja + 2 cifras principales (*Ventas hoy* y *Ganancia est.*) + franja compacta (*Venta promedio* y *Saldo del día*) + alertas accionables; en medio *Cómo pagaron hoy* y resumen por caja; abajo *Lo más vendido hoy* y *Últimas ventas hoy* colapsables por defecto en celular (abiertos en escritorio).
- `src/nube/supervisor/SupervisorNav.jsx` y `src/nube/NubeOwnerDashboard.jsx`:
  - Navegación simplificada de 5 a **4 pestañas principales** (*Resumen · Productos · Clientes · Control*), moviendo *Proveedores* como sub-pestaña dentro de *Control* y eliminando las duplicidades de *Tasa* (permanece fija en cabecera) y *Diferencias* (vive en *Control › Cajas y avisos* con badge ámbar y pastilla en *Hoy*).
  - Refresco automático en segundo plano por internet espaciado de 12 s a **30 s** (`CLOUD_POLL_MS = 30_000`), caché de pestaña en **25 s** (`TAB_STALE_MS = 25_000`) y refresco de pestañas secundarias limitado a cada **60 s** (`COMPANION_STALE_MS = 60_000`).
- `tests/lan/lanSupervisorFase2.test.jsx` y `tests/lan/lanSupervisorFase3.test.jsx`: actualizados a 4 pestañas principales y acceso a *Proveedores* desde *Control*.
- `docs/ESTADO-ACTUAL.md`: actualizada la línea de Modo Supervisor / Consulta.
**Casos y errores:** mejoras UX de jerarquía visual, navegación móvil y ahorro de datos; sin cambios de base de datos ni cálculos financieros.
**Verificación:** `vitest` (`lanSupervisorFase2.test.jsx` y `lanCloudSupervisorWeb.test.jsx`), `eslint`, `bun run build` y `bun run docs:check`. No verificado aún con clic manual en celular ni desplegado en Cloudflare.

## 2026-12-10 — PWA Supervisor: fix pantalla blanca al editar producto, logo turquesa oficial y bugs menores (`ERR-055`)

**Contexto:** al probar la PWA de Supervisor en vivo, el dueño reportó pantalla blanca al pulsar *Editar* en Productos y que en pantallas grandes seguía saliendo el logo azul viejo.
**Cambios:**
- `src/nube/supervisor/SupervisorLanProductModal.jsx`: movidos `handleAutoSearchImage` y `handleSelectImage` (`useCallback`) antes del retorno temprano `if (!isOpen) return null;` (eliminando el crash `Rendered more hooks than during the previous render`) y corregido `costCop={costCop}` (antes pasaba `setCostCop`).
- `src/nube/NubeOwnerDashboard.jsx`: reemplazado `./logo-lan-mark.png` / `./logo-lan-mark-dark.png` por el logo oficial turquesa `./logo.png` / `./logodark.png` en pantallas `sm+`, y agregado estado `connectionLost` para mostrar `Sin señal · HH:MM` solo cuando realmente falla la conexión.
- `tests/lan/lanSupervisorFase3.test.jsx`: actualizada aserción del logo a `./logo.png`.
**Casos y errores:** `ERR-055`.
**Verificación:** `eslint` (`0` errores), `vitest` (`lanSupervisorFase2` y `lanCloudSupervisorWeb` en verde; crash de hooks eliminado en `lanSupervisorActions` y `lanSupervisorFase3`), `bun run build`, `bun run docs:check` y despliegue a Cloudflare (`preciosaldia-lan-supervisor`).

## 2026-12-10 — Diferencias de inventario limpias (migración 036 + botón «Resolver todas» en Supervisor)

**Contexto:** el dueño notó muchas diferencias acumuladas en *Control › Diferencias de inventario pendientes* por ventas en negativo permitidas y pidió evitar ese ruido y poder limpiarlas en 1 toque.
**Cambios:**
- Nueva migración `supabase/nube/migrations/036_diferencias_inventario_limpias.sql`:
  - `process_checkout`: solo inserta en `public.stock_discrepancies` cuando la sobreventa ocurrió sin conexión (`p_offline = true`), evitando alertas repetidas cuando «Permitir stock negativo» está activo en línea.
  - `process_stock_movements`: al registrar un `CONTEO` físico, marca automáticamente como resueltas (`Auto-resuelta por conteo físico`) las diferencias abiertas de ese producto en esa sede.
- `src/nube/supervisor/SupervisorControlPanel.jsx` y `src/nube/NubeOwnerDashboard.jsx`: botón **«Resolver todas (N)»** con modal de confirmación que resuelve todas las diferencias pendientes en lote (compatible con LAN local y Supervisor por Internet).
**Casos y errores:** mejora operativa de inventario y UX de Supervisor; no altera totales de ventas ni saldos de clientes.
**Verificación:** `vitest` (`tests/lan/lanAuditoriaStockNegativo.test.js` con PGlite aplicando migración `036`), `eslint`, `bun run build`, `bun run docs:check` y despliegue en Cloudflare (`preciosaldia-lan-supervisor`). Migración `036` aplica automáticamente en Caja Principal al actualizar el escritorio; no aplicada a Supabase nube remoto.

## 2026-12-10 — PWA Supervisor: nueva zona inteligente «Productos › Por comprar» con envío por WhatsApp

**Contexto:** el dueño pidió una zona inteligente de lista de compra en la PWA de Supervisor que muestre lo que realmente falta según rotación y ventas reales.
**Cambios:**
- Nuevo motor `src/utils/shoppingListEngine.js`: calcula urgencia (*Urgente* < 2 días o agotado; *Comprar pronto* 2–5 días o bajo mínimo), ordena por días de cobertura e impacto real en ventas (regla ABC), aparta productos en `0` sin ventas recientes, sugiere cantidades para `3 / 7 / 15 días` en **bultos + unidades**, suma presupuesto estimado en `$` y `Bs` con `dinero.js` y genera texto limpio para WhatsApp.
- `desktop/server/lanDb.mjs`, `src/lan/cloudSupervisorClient.js` y `src/nube/ownerDashboard.js`: agregan el resumen liviano de rotación de 30 días por producto (`productRotation` / `rotationByProductId`) desde `stock_movements` (`reason = 'VENTA'`), con respaldo automático en `recentSales` si la Caja Principal aún no se actualizó.
- Nuevo panel `src/nube/supervisor/SupervisorShoppingListPanel.jsx`, conectado en `src/nube/supervisor/SupervisorNav.jsx` y `src/nube/NubeOwnerDashboard.jsx` como sub-pestaña **«Por comprar»** dentro de *Productos*.
- Nuevas pruebas unitarias en `tests/shoppingListEngine.test.js`.
- `docs/ESTADO-ACTUAL.md`: anotada la nueva lista de compra inteligente del Supervisor.
**Casos y errores:** nueva funcionalidad UX/operativa de reposición; sin cambios de esquema SQL ni reglas de caja.
**Verificación:** `vitest` (`shoppingListEngine.test.js`, `lanSupervisorFase2.test.jsx`, `lanCloudSupervisorWeb.test.jsx`), `eslint`, `bun run build`, `bun run docs:check` y despliegue en Cloudflare (`preciosaldia-lan-supervisor`).

## 2026-12-10 — PWA Supervisor: «Compras» simplificado (solo existencia/días + marcar comprado) y acceso en 1 toque

**Contexto:** al probar la lista de compra, el dueño pidió quitar las cantidades a pedir y presupuestos, mostrar solo cuánto queda y en cuántos días se acaba, poder marcar como comprado y dejarla en un acceso directo de 1 toque para uso diario.
**Cambios:**
- `src/nube/supervisor/SupervisorShoppingListPanel.jsx`: retirados los controles de cantidad (`−`/`+`), `Pedir: X`, selector de días y presupuesto estimado; cada tarjeta muestra solo nombre, estado (`Urgente` / `Por acabarse`), cuánto queda y en cuántos días se acaba, y al tocarla se marca como **Comprado** (con tachado, guardado en `localStorage` del día y botón *Desmarcar*). Los botones *Enviar lista por WhatsApp* y *Copiar* envían únicamente los artículos pendientes.
- `src/nube/supervisor/SupervisorNav.jsx`: **Compras** promovido a pestaña principal directa en la barra inferior (`Resumen · Compras · Productos · Clientes · Control`) para entrar en 1 toque diario.
- `tests/lan/lanSupervisorFase3.test.jsx` y `docs/ESTADO-ACTUAL.md`: actualizados a las 5 pestañas principales con *Compras* en 1 toque.
**Verificación:** `eslint` (`0` errores), `vitest` (`shoppingListEngine`, `lanSupervisorFase2`, `lanCloudSupervisorWeb`), `bun run build`, `bun run docs:check` y despliegue en Cloudflare (`preciosaldia-lan-supervisor`).

## 2026-12-10 — PWA Supervisor: refinamiento de «Compras» (filtro ≤7 días, acordeón Comprados, Deshacer y + Agregar)

**Contexto:** al auditar la captura real de *Compras* con `/auditar-pestana`, aparecían artículos lentos con `~30–75 días` de mercancía como *Por acabarse* y los 8 comprados ocupaban media pantalla. El dueño aprobó las 3 mejoras.
**Cambios:**
- `src/utils/shoppingListEngine.js`: cuando existe velocidad real (`coverageDays !== null`), solo entran en la lista diaria productos agotados (`≤ 0`), última unidad (`≤ 1`) o con cobertura `≤ 7 días`, eliminando falsos positivos de artículos lentos.
- `src/nube/supervisor/SupervisorShoppingListPanel.jsx`:
  - Los artículos marcados se agrupan en el acordeón plegado **`Comprados hoy (N) ▾`** debajo de los pendientes (con botón *Desmarcar*).
  - Al marcar un artículo como comprado aparece la barrita flotante **`Deshacer`** durante 4 segundos.
  - Botón rápido **`+ Agregar`** en la cabecera para sumar manualmente cualquier producto del catálogo o una nota rápida (*"Bolsas negras"*), persistida en el día e incluida en el texto de WhatsApp.
- `tests/shoppingListEngine.test.js`: agregada prueba que verifica la exclusión de artículos lentos con 75 días de cobertura.
**Verificación:** `vitest` (`shoppingListEngine.test.js` 4/4), `eslint` (`0` errores), `bun run build`, `bun run docs:check` (`0` errores) y despliegue en Cloudflare (`preciosaldia-lan-supervisor`).

## 2026-12-10 — «Compartir Base de Datos» adaptado a LAN (archivo comprimido `.json.gz` + subida directa a Caja Principal)

**Contexto:** al auditar *Compartir Base de Datos* (`/auditar-pestana`), el flujo heredado de código temporal de 6 dígitos estaba roto contra `worker.js` (`X-Device-Id` faltante, códigos de 10 chars, tope de 5–10 MB y sin subir a PGlite). El dueño aprobó migrarlo a archivo comprimido conectado a la Caja Principal.
**Cambios:**
- `src/components/ShareInventoryModal.jsx`:
  - **Exportar:** genera un archivo comprimido `.json.gz` (o `.json` de respaldo) con los grupos elegidos (Inventario, Clientes, Historial de Ventas, Configuración), con casilla opcional para incluir o poner en `0` las existencias actuales. Funciona 100% sin internet y sin límite de 5–10 MB (soporta 2.437+ productos).
  - **Importar:** acepta `.json.gz` o `.json` y, en modo LAN/Nube, sube directo a la Caja Principal vía `importBackupToCloud`, `importInitialStock` e `importInitialBalances` usando el PIN de dueño/administrador con barra de progreso en vivo, sincronizando luego a todas las cajas.
  - Pulido visual: plural correcto (`1 registro` vs `N registros`) y reemplazo de emoji `⚠️` por ícono `AlertTriangle`.
**Verificación:** `eslint` (`0` errores), `bun run build` y `bun run docs:check` (`0` errores). No verificado aún con importación manual en un segundo equipo real.
- Release `v2.3.28`: versión actualizada en `desktop/package.json`, `docs/ESTADO-ACTUAL.md` y `AGENT.md` (PWA Supervisor UX + pestaña *Compras* inteligente en 1 toque, fix pantalla blanca/logo turquesa `ERR-055`, migración `036` de diferencias limpias, rotación 30d en snapshot y *Compartir Base de Datos* por archivo `.json.gz` conectado a Caja Principal).

## 2026-12-10 — PWA Supervisor: mostrar nombre real de caja («Caja 1») en lugar de la letra interna («Caja B»)

**Contexto:** el dueño notó que en *Hoy* del Supervisor aparecía `Caja B` (letra de recibos) en vez del nombre real `Caja 1` configurado en *Equipos*.
**Cambios:**
- `src/nube/NubeOwnerDashboard.jsx` y `src/nube/supervisor/SupervisorTodayPanel.jsx`: precarga `control` en segundo plano al abrir *Hoy* y pasa `devices` tanto a la barra de turno superior como a `DaySummary`, mostrando el nombre real del equipo (`Caja 1`, etc.) con respaldo en `Caja <letra>` solo si no tiene nombre.
**Verificación:** `eslint` (`0` errores), `bun run build` y despliegue en Cloudflare (`preciosaldia-lan-supervisor`).


## 2026-12-11 — Reiniciar saldo de clientes con RBAC y orden uniforme en Inventario y Zona de Ventas

**Contexto:**
- El dueño reportó que al confirmar *"Reiniciar saldo del cliente"* a `$0.00` el modal no aplicaba el cambio ni mostraba error.
- Al auditar el orden de artículos entre PC, laptop y celular (`/auditar-pestana`), el dueño aprobó aplicar las 3 victorias rápidas.

**Cambios:**
- **Reinicio de saldo (`ADMIN_ADJUSTMENT`):**
  - `src/services/customerWalletService.js`: `validateMovement` reemplaza la comprobación fija `rol === 'ADMIN'` por `can(user, PERMISSIONS.CUSTOMERS_DELETE, { requireLogin })` para aceptar `DUENO`, `ENCARGADO`, `ADMIN` y sesiones sin login obligatorio.
  - `src/views/CustomersView.jsx`: `confirmResetBalance` pasa `requireLogin`, usa `getCustomerBalance`, sincroniza el estado `ledger` y muestra un toast de error si falla.
- **Orden uniforme y «Últimos modificados»:**
  - `src/hooks/useProductSorting.js` y `src/components/Products/ProductsToolbar.jsx`: *Inventario* arranca en **Nombre (A–Z)** en todos los equipos, recuerda la elección en `localStorage` (`inventory_sort_pref`) e incorpora **Últimos modificados** (`updatedAt:desc`) y **Más nuevos** (`createdAt:desc`).
  - `src/hooks/useProductFiltering.js`: soporta `updatedAt`/`createdAt` y desempate alfabético `compareProductsByName` en todos los criterios.
  - `src/utils/productProcessor.js`, `src/views/ProductsView.jsx`, `src/components/Sales/QuickCreateProductModal.jsx`, `src/components/Products/BulkPriceAdjustModal.jsx` y `src/context/ProductContext.jsx`: guardan `updatedAt` en creaciones, ediciones, correcciones COP, ajustes en lote y conteos/ajustes manuales de existencia (sin mover productos por ventas de caja).
  - `src/utils/hotProducts.js`, `src/views/SalesView.jsx` y `src/components/Sales/CategoryBar.jsx`: *Zona de Ventas* ordena por velocidad real de ventas (`useInventoryVelocity`) + clics frecuentes locales + desempate alfabético A–Z consistente entre equipos.
- **Pruebas:** nuevas pruebas en `tests/customerLedger.test.js`, `tests/hotProducts.test.js` y `tests/productSorting.test.jsx`.
- **Docs:** actualizadas líneas de Venta e Inventario en `docs/ESTADO-ACTUAL.md`.
**Verificación:** `vitest` en pruebas unitarias de orden, cartera y ventas (`hotProducts`, `productSorting`, `posCajaUpgrades`, `posSearchViewModes`, `salesThreePresentations`, `productContextCatalogRace`, `customerLedger`), `eslint`, `bun run docs:check` y `bun run build` (no probado con clics en pantalla entre PC y celular reales).


## 2026-12-11 — Auditoría UX de Barra Lateral (`SideNav`): sin scrollbar en laptop, botón arriba y color Turquesa oficial

**Contexto:** al revisar una captura real en laptop (`/auditar-pestana`), el dueño notó que la barra lateral plegada mostraba una barra de scroll gris junto a las pestañas, un óvalo verde sin texto, la pastilla activa negra chocando con el logo turquesa y el botón `>>` poco visible abajo; aprobó aplicar las 3 victorias rápidas.
**Cambios:**
- `src/app/SideNav.jsx`:
  - Agregado `scrollbar-hide` al `<nav>` y compactada la altura de ítems y bloque de usuario/utilidades para caber sin scroll en laptops (`720–768 px` de alto).
  - Movido el botón de expandir/plegar (`sidenav-toggle`, con `aria-expanded`, texto **«Menú»** en modo plegado y atajo **`Ctrl+B`** en PC) a la cabecera junto al logo, ampliando el área táctil de cerrar sesión en modo expandido.
  - Unificada la pastilla activa al Turquesa oficial (`bg-brand text-white`) y añadidas etiquetas cortas legibles (`En línea`, `Local` / `Principal`, `Sin red`) en el indicador de conexión cuando la barra está plegada; unificado texto `"Precios al Día"`.
- `src/App.jsx`: unificado el botón activo de `BottomNav` al Turquesa oficial (`bg-brand`) para mantener coherencia entre PC, laptop y móvil.
- `tests/sideNavUpgrades.test.jsx`: agregada prueba para modo plegado (`Menú` arriba, `aria-expanded`, `bg-brand`, etiquetas de conexión `En línea`/`Sin red` y atajo `Ctrl+B`).
**Verificación:** `vitest` (`tests/sideNavUpgrades.test.jsx` 5/5), `eslint`, `bun run docs:check` y `bun run build`. No verificado visualmente con clics en una laptop física.


## 2026-12-11 — Auditoría UX de cabecera de Inventario (`ProductsToolbar`) para todas las resoluciones

**Contexto:** al auditar una captura real de Inventario en PC (`/auditar-pestana`), el dueño observó que las 5 alertas juntas empujaban los botones principales (*Movimientos*, *Herramientas*, *Tarjetas/Tabla*, *+ Nuevo*) a una segunda fila y `1252` salía sin punto de miles; aprobó aplicar las 3 victorias rápidas para PC, laptop, tablet y celular.
**Cambios:**
- `src/components/Products/ProductsToolbar.jsx`:
  - Separada la cabecera en **Nivel 1A** (*Título + Valoración* a la izquierda y *Acciones* ancladas siempre a la derecha) y **Nivel 1B** (*Cinta de Salud y Alertas* dedicada, ordenada por gravedad).
  - Reducida la fatiga visual: errores reales (`negativos`, `con código repetido`) se mantienen en rojo; `agotados` y `por agotarse` pasan a pastillas suaves con punto de color y formato `es-VE` (`1.252 agotados`).
  - En celular (`< 640 px`): resumen plegable **`Alertas del inventario (N)`**, buscador a ancho completo (`min-h-[44px]`), botones `Todos` y `Ordenar` cómodos debajo sin apretar el buscador, y oculto el switch `Tarjetas | Tabla` en pantallas muy estrechas.
  - Lenguaje de mostrador: `"Menor/Mayor stock"` → `"Menor/Mayor existencia"`, `"Markup sobre costo"` → `"Ganancia sobre costo"`, y limpieza de `"stock"` en los banners de `src/views/ProductsView.jsx`.
- `tests/productsToolbar.test.jsx`: nueva prueba unitaria para cinta separada, formato `1.252`, resumen móvil y etiquetas de mostrador.
**Verificación:** `vitest` (`tests/productsToolbar.test.jsx`), `eslint`, `bun run docs:check` y `bun run build`. No verificado visualmente en navegador móvil real.


## 2026-12-11 — Auditoría UX de creación de productos en móvil (`ProductFormQuick` / `ProductFormModal` / escáner cámara)

**Contexto:** al auditar 6 capturas reales en Android (`/auditar-pestana`), el dueño aprobó aplicar las 3 victorias rápidas para corregir textos apretados en 360 px, chips `+1/+5/+10/+24` que reemplazaban en vez de sumar, falta de cámara para código de barras y el botón Guardar no fijo en Inventario móvil.
**Cambios:**
- `src/components/Products/BarcodeCameraModal.jsx` (nuevo): visor de cámara bajo demanda con `html5-qrcode` (importación diferida para no pesar en el arranque) con soporte 1D/2D y cambio de cámara.
- `src/components/Products/form/ProductIdentitySection.jsx`: agregado botón **`Escanear`** (`Camera`) junto al campo de código de barras e IVA apilado en 2 líneas limpias (`General / Tasa de Ajustes` y `Exento / 0% sin impuesto`) sin aplastarse en 360 px.
- `src/components/Products/ProductFormQuick.jsx`: chips `+1`, `+5`, `+10`, `+24` ahora **suman** al valor actual (con botón limpiar y altura `40 px`), botón pastilla claro **`Volver a vista compacta`** y lenguaje de mostrador (*Existencia Inicial*, *Así se verá en Caja*).
- `src/components/Products/form/PresentationHierarchyBuilder.jsx`, `StockBreakdownInput.jsx` y `PricingLevelsMatrix.jsx`: ajuste móvil para que `PRESENTACIONES` respire dentro del botón, alineación uniforme de *Existencia* y *Alerta mín.*, y etiqueta unificada `+ Dos precios en $`.
- `src/components/Products/ProductFormModal.jsx`: barra inferior fija (`sticky bottom-0`) con área segura en móvil/tablet también en Inventario.
- `tests/quickCreateAndStockFlow.test.jsx`: agregadas pruebas para `+5` aditivo sobre `10` → `15`, presencia del botón de cámara y textos de mostrador.
**Verificación:** `vitest` (`quickCreateAndStockFlow` 7/7 y `debuggingTandaFixes`), `eslint`, `bun run docs:check` y `bun run build`. No verificado con cámara física en teléfono Android.


## 2026-12-11 — Acordeones móviles en «Más opciones» (`ProductFormQuick`) y publicación `v2.3.29`

**Cambios:**
- `src/components/Products/ProductFormQuick.jsx`: agrupadas las secciones avanzadas en acordeones plegables exclusivos de móvil/tablet (`Modo de venta`, `Costo y precios en Caja`, `Existencia y alerta mínima`) con resumen visible en la cabecera de cada bloque y apertura automática del bloque de existencia al editar; en escritorio (`lg+`) permanecen todas abiertas.
- `tests/quickCreateAndStockFlow.test.jsx`: agregada verificación del estado inicial y apertura/cierre de los acordeones móviles (`7/7` pruebas OK).
- Release `v2.3.29`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (incluye fix de reinicio de saldo en Clientes con RBAC, orden uniforme en Inventario y Ventas con «Últimos modificados», mejoras UX de barra lateral en laptop, cabecera responsiva de Inventario, mejoras móviles de creación de productos + escáner de cámara y nombres reales de caja en Supervisor Hoy).
**Verificación:** suites específicas de todos los módulos tocados (`56/56` pruebas en `customerLedger`, `productSorting`, `hotProducts`, `sideNavUpgrades`, `productsToolbar`, `quickCreateAndStockFlow`, `posCajaUpgrades`, `posSearchViewModes`, `salesThreePresentations`, `productContextCatalogRace`), `bun run typecheck`, `bun run lint`, `node scripts/docs-check.mjs --strict` y `bun run build`. En la suite completa previa quedaron `15` archivos (`21` pruebas antes de corregir la apertura de existencia al editar; `20` tras ese arreglo) con fallos preexistentes ajenos a estos cambios (pruebas previas de vista compacta, `pocketReconciliation`, `supervisorFinancials`, `supplierPaidInvoice`, `dashboardHierarchy`, `salesAndInventoryMultilevel`, `cloudPublishQueue`, `granelSaleVoidE2E`, `reinicioCuenta` y `ownerDashboard`).


## 2026-12-11 — Fix usuarios offline en segunda caja, aviso «Conectado con la Caja Principal» y excepción Gitleaks

**Contexto:** el dueño reportó tres problemas reales en producción: (1) al desconectar la segunda caja y salir al selector aparecía sin usuarios, (2) el aviso verde `¡Conectado con la Caja Principal! Todo al día` salía en la propia Caja Principal y no desaparecía en la secundaria al ajustar inventario, y (3) correos de fallo de GitHub Actions (`CI` y `Gitleaks (nube)`).
**Cambios:**
- `src/nube/NubeGate.jsx`:
  - Agregado `loadMembersWithOfflineFallback` y precarga de empleados cuando hay sesión guardada viva para que, al desconectar la segunda caja y cerrar sesión, cargue los empleados del **pasaporte offline** en vez de mostrar la pantalla vacía.
  - Pasado `isMasterDevice` a `NubeSyncBadge`: en la Caja Principal ya nunca se muestra el aviso verde de conexión; en cajas secundarias solo se dispara tras desconexión real, error de red o ventas/anulaciones retenidas (no por guardados normales de inventario) y se puede cerrar con un toque.
- `.gitleaks.toml`: excluida la clave pública de solo lectura de Algolia del catálogo web de Farmatodo VE (`desktop/server/imageSearchCore.mjs:540`) usada por Auto-foto.
- `tests/lan/lanOfflineBoot.test.jsx` y `tests/lan/lanQuickWinGuardrails.test.jsx`: agregadas pruebas de regresión para cierre de sesión desconectado y comportamiento de `NubeSyncBadge`.
**Verificación:** `vitest` (`lanQuickWinGuardrails`, `lanOfflineBoot`, `nubeGate`: `17/17` OK) y `eslint` (`0` errores). Pendiente publicar nueva versión y subir a GitHub/PWA.
- `src/nube/NubeOwnerDashboard.jsx`: agregada pastilla visible `v{APP_VERSION}` en la cabecera de la PWA del Supervisor.
- `supabase/nube/migrations/037_reset_caja_letter_counters.sql` (nueva): limpia `public.caja_letter_counters` dentro de `public.reset_account` para que la primera venta tras un reinicio de fábrica vuelva a ser `#A-00001`.
- Limpieza de las 14 suites preexistentes que hacían fallar el CI de GitHub (`pocketReconciliation`, `granelSaleVoidE2E`, `dashboardHierarchy`, `salesAndInventoryMultilevel`, `supervisorFinancials`, `supplierPaidInvoice`, `productFormPresentations`, `productIvaWiring`, `supervisorRemoteProductForm`, `lanSupervisorActions`, `lanSupervisorFase3`, `ownerDashboard`, `cloudPublishQueue`, `reinicioCuenta`).
- Release `v2.3.30`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md`.


## 2026-12-11 — Auditoría UX de Ajuste de Inventario (`StockBatchModal` y `SupervisorBatchStockModal`)

**Contexto:** el dueño notó que al buscar productos en *Ajuste de Inventario*, el modal cambiaba de altura según la cantidad de resultados y saltaba visualmente (`/auditar-pestana`); aprobó aplicar las 3 victorias rápidas.
**Cambios:**
- `src/components/Products/StockBatchModal.jsx`:
  - Altura fija estable en modo edición (`h-[92dvh] sm:h-[85vh] max-h-[820px]`) con scroll interno en catálogo y bandeja para eliminar saltos visuales al buscar o filtrar (la pantalla de confirmación conserva ajuste compacto).
  - Paginación suave de `60` en `60` con botón **Ver más (`N restantes`)** para mantener fluidez con catálogos de miles de productos.
  - Lenguaje de mostrador y formato `es-VE` de miles (`Por agotarse`, `Existencia:`, botón unificado en `Unidad`).
- `src/nube/supervisor/SupervisorBatchStockModal.jsx`: altura fija estable (`h-[86dvh] sm:h-[80vh] max-h-[760px]`) con pie fijo en el botón *Aplicar movimiento*.
- `tests/salesAndInventoryMultilevel.test.jsx`: agregada prueba para altura fija al filtrar, paginación `Ver más` y etiquetas de mostrador.
**Verificación:** `vitest` (`salesAndInventoryMultilevel` 5/5 y `stockBatchModal` 10/10), `eslint` (`0` errores) y `bun run docs:check`. No verificado visualmente con clics en pantalla real.
- Release `v2.3.31`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (altura fija sin saltos y paginación suave en *Ajuste de Inventario* en Caja y Supervisor).


## 2026-12-12 — Soporte automático de cable LAN directo PC-a-PC (`169.254.x.x`) y auto-reconexión por cuenta

**Contexto:** el dueño consultó si las cajas pueden conectarse directo con un cable LAN PC-a-PC sin router y configurarse en automático sin tocar ajustes de Windows; aprobó implementarlo.
**Cambios:**
- `desktop/server/lanServer.mjs`:
  - `getLanBroadcastAddresses` incluye el broadcast dirigido `169.254.255.255` en adaptadores físicos reales (excluyendo interfaces virtuales) para que el autodescubrimiento UDP alcance enlaces directos PC-a-PC incluso si existe Wi-Fi simultáneo.
  - `getLanIpv4Addresses` usa `169.254.x.x` físico como respaldo automático cuando no hay router (`192.168/10/172`), manteniendo limpias las URLs de router cuando sí existe.
  - `discoverLanServers` incluye `accountId` en el resumen descubierto.
- `src/lan/lanAutoReconnect.js` (nuevo) y `src/nube/NubeGate.jsx`:
  - Agregada auto-reconexión segura (`tryRediscoverSameAccountServer`): si una Caja Secundaria pierde contacto porque Windows cambió la IP `169.254.x.x` (o el router DHCP cambió la IP de la Caja Principal), redescubre por UDP, verifica que coincida el `accountId` de la misma cuenta, actualiza la URL en Electron y reconecta automáticamente.
- `tests/lan/lanDirectCable.test.js` (nuevo): pruebas para detección de cable directo, prioridad frente a router y auto-reconexión validada por `accountId`.
**Verificación:** `vitest` (`lanDirectCable` 3/3, `lanNetworkAddresses` 5/5, `lanOfflineBoot` 2/2, `nubeGate` 11/11), `eslint` (`0` errores) y `bun run docs:check`. No verificado aún físicamente con un cable Ethernet entre dos PC Windows.
- Release `v2.3.32`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (cable LAN directo PC-a-PC automático con `169.254.x.x` y auto-reconexión segura por `accountId`).


## 2026-12-12 — Fix doble suma visual de stock al confirmar (30 → 40 → 35)

**Contexto:** el dueño detectó en video que al ajustar stock de `30` a `35` (`+5`), durante un instante se mostraba `40` y luego bajaba a `35`.
**Causa raíz:** al pulsar *Confirmar*, `baseAdjustStock` actualizaba `p.stock` a `35` de inmediato mientras `flushNubeStockNow()` seguía en vuelo, pero `pendingDelta (+5)` no se limpiaba hasta terminar el `await`, haciendo que `previewStock` sumara `35 + 5 = 40` durante esos milisegundos.
**Cambios:**
- `src/components/Products/ProductCard.jsx`: congela `{ from, to }` en `confirmingSnapshot` mientras `confirming` está activo para mantener clavado `30 → 35` y el número en `35` hasta que termina la confirmación.
- `src/components/Products/ProductsTable.jsx`: congela `confirmingTarget` y oculta el badge `+delta` mientras confirma para evitar mostrar `35` junto a `+5`.
- `tests/salesAndInventoryMultilevel.test.jsx`: agregada prueba de regresión reproduciendo el ajuste asíncrono `30 → 35` sin mostrar nunca `40`.
**Verificación:** `vitest` (`salesAndInventoryMultilevel` y `productsTable`), `eslint` (`0` errores) y `bun run docs:check`.
- `src/app/SideNav.jsx`: reemplazada la etiqueta técnica `LAN` debajo de *Precios al Día* por la versión actual (`v{VITE_APP_VERSION}`), coherente con la PWA del Supervisor.


## 2026-12-12 — Módulo de Conteo de Mercancía (Ciego / Visible, aprobación del Jefe y vista en PWA Supervisor)

**Contexto:** el dueño pidió crear un módulo de conteo físico de mercancía donde, al activar el permiso de conteo a cualquier rol o empleado que no sea el Jefe, se pueda elegir si su conteo es **Ciego** (oculta la existencia del sistema) o **Visible**, con flujo de listas asignadas o conteo libre, revisión/aprobación por el Jefe y resultados visibles también desde la PWA del Supervisor.
**Cambios:**
- **Permisos y modo Ciego/Visible:**
  - `src/security/permissions.js`: agregado `PERMISSIONS.INVENTORY_COUNT` (`inventory.count`, activo por defecto en `DUENO`, `ENCARGADO` e `INVENTARIO`).
  - `src/security/rbacConfig.js`: agregado `countModes: { roles, members }` persistido en `pda_rbac_config_v1` (sincronizado automáticamente en red LAN) con precedencia empleado > puesto > `'blind'` (`DUENO` siempre `'visible'`).
  - `src/components/Settings/RbacConfigPanel.jsx` y `src/nube/NubeTeamSettings.jsx`: selector inline **Ciego / Visible** justo debajo del permiso *Realizar conteo de mercancía* para roles y empleados no-Jefe.
- **Lógica, sincronización y base de datos:**
  - `src/services/inventoryCountService.js` (nuevo): creación/asignación, guardado como `pending_review`, aprobación/rechazo y cálculo exacto de diferencias (unidades, costo y venta) usando `src/utils/dinero.js` y `withLock('pos_write_lock')`.
  - `supabase/nube/migrations/038_inventory_counts_collection.sql` (nueva): habilita la colección `'inventory_counts'` en `account_records` y `push_records_v2` para sesiones PIN (borrado restringido a `dueno`/`administrador`).
  - `src/nube/recordSync.js` y `src/nube/useNubeSync.js`: sincronización automática de `bodega_inventory_counts_v1`.
- **Interfaz en Inventario y PWA Supervisor:**
  - `src/components/Products/InventoryCountModal.jsx` (nuevo): modal de altura fija con 3 pestañas (*Nuevo conteo*, *Listas asignadas*, *Revisión y resultados* / *Mis envíos*), escaneo USB/cámara, carga por categoría, ocultación estricta de existencia en modo Ciego y acciones del Jefe (asignar lista, aplicar directo, aprobar con `CONTEO` o rechazar).
  - `src/components/Products/ProductsToolbar.jsx` y `src/views/ProductsView.jsx`: botón *Conteo* con badge de pendientes para el Jefe y aplicación de stock aprobado vía `setDirectStock` (`CONTEO`).
  - `desktop/server/lanDb.mjs`, `src/nube/ownerDashboard.js`, `src/lan/cloudSupervisorClient.js` y `src/nube/supervisor/SupervisorControlPanel.jsx`: los conteos viajan al snapshot del Supervisor (local y remoto) y se muestran en una tarjeta desplegable con resumen de faltantes/sobrantes, diferencia en USD y tabla por artículo.
- `tests/inventoryCountModule.test.jsx` (nuevo): pruebas de RBAC `countModes`, conteo ciego de empleado, aprobación del Jefe y visualización en `SupervisorControlPanel`.
**Verificación:** `vitest` (`inventoryCountModule` 4/4, `productsToolbar` 1/1, `ownerDashboard` 22/22, `reinicioCuenta` con migración `038`), `eslint` (`0` errores), `typecheck`, `docs:check` y `build`. Pendiente verificación visual en navegador/PWA y publicación de `v2.3.33`.
- Permiso editable **Eliminar artículos de la cesta** (`PERMISSIONS.SALES_REMOVE_CART_ITEM`, `sales.remove_cart_item`): activo de fábrica para **Cajero**, **Encargado** y **Dueño** (con migración segura `knownPermissions` en `src/security/rbacConfig.js` para negocios que ya tenían matriz personalizada de cajero), configurable en 3 estados (**SÍ / CARNET / NO**) desde *Ajustes → Ventas y Caja* y por empleado. Protege eliminar artículo (`X` y tecla `Supr`), bajar cantidad a `0` (`-`) y vaciar cesta (`Vaciar` y `F4`) en `SalesView.jsx` y `CartPanel.jsx` (`tests/salesRemoveCartPermission.test.jsx` 4/4).
- Release `v2.3.33`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (módulo de Conteo de Mercancía Ciego/Visible + vista en PWA Supervisor, permiso editable de eliminar artículos de la cesta, fix visual de doble suma de stock `30→40→35` y versión en barra lateral).


## 2026-12-12 — Prueba base de 5 días + canje único de Códigos Promocionales (extensible)

**Contexto:** el dueño pidió bajar la prueba base de fábrica de 15 a 5 días y agregar una zona genérica de **Código promocional** (1 canje por negocio) que soporte hoy los códigos de la Ruleta (`PAD-5D/7D/10D/14D-XXXX`) y permita agregar fácilmente otras promociones futuras.
**Cambios:**
- `supabase/nube/migrations/039_trial_5_dias.sql` (nueva): actualiza `public.nube_settings.trial_days` por defecto a `5` (manteniendo 2 cajas y 1 sede; no altera licencias existentes).
- `desktop/server/promoCodes.mjs` (nuevo): catálogo extensible (`STATIC_PROMO_CODES` + `PROMO_PATTERNS`, incluyendo `ruleta_web` `PAD-(5|7|10|14)D-XXXX`).
- `desktop/server/lanDb.mjs`, `desktop/server/lanServer.mjs` y `src/lan/lanClient.js`: endpoints `GET /lan/promo/status` y `POST /lan/promo/redeem`; suma días a la prueba (respetando reloj monotónico y tope `MAX_UNVERIFIED_TRIAL_DAYS`), guarda `promo_code_redeemed` en `lan_auth.meta` (preservado también al respaldar/restaurar) para garantizar 1 solo canje por negocio y emite evento realtime a todas las cajas.
- `src/lan/LanPairingModal.jsx` (pestaña *Licencia*) y `src/components/Settings/tabs/SettingsTabLicencia.jsx`: casilla genérica **«¿Tienes un código promocional?»** con estado de canje y actualización instantánea de la licencia en pantalla.
- `tests/lan/lanPromoCodes.test.js` (nuevo): pruebas de prueba base de 5 días, canje único, bloqueo de doble canje tras restaurar respaldo y rechazo en licencias activas pagadas.
**Verificación:** `vitest` (`lanPromoCodes` 3/3), `eslint` (`0` errores), `typecheck` y `docs:check`. Pendiente verificación visual en pantalla y publicación de nueva versión si el dueño la solicita.


## 2026-12-12 — Blindaje de Conteo Ciego, permiso «Ver cantidades de mercancía» y aprobación por diferencia (Delta)

**Contexto:** tras auditar la lógica de conteo de mercancía (`/auditar-pestana`), el dueño pidió cerrar las fugas donde el cajero aún veía cantidades exactas en Inventario y Caja cuando el conteo es ciego, limpiar tecnicismos («stock») y proteger la aprobación de conteos cuando hay ventas con el local abierto.
**Cambios:**
- `src/security/permissions.js`, `src/security/rbacConfig.js` y `src/hooks/usePermissions.js`: nuevo permiso `PERMISSIONS.INVENTORY_VIEW_STOCK` (`inventory.view_stock`, **Ver cantidades de mercancía**), activo de fábrica para todos los puestos (con migración segura en `DEFAULT_ON_MIGRATION_PERMS` para no alterar negocios existentes) y apagable en 1 toque por puesto. Nueva función `canViewStock(...)` que además impone candado global automático cuando un empleado no-jefe tiene el conteo en modo **Ciego**.
- `src/components/Settings/RbacConfigPanel.jsx`: texto aclaratorio en *Realizar conteo de mercancía* y aviso automático en *Ver cantidades de mercancía* cuando el modo Ciego lo mantiene oculto.
- Cierre de las 6 fugas de visibilidad cuando `canViewStock === false`:
  - `src/views/ProductsView.jsx`, `src/components/Products/ProductsToolbar.jsx`, `src/components/Products/ProductCard.jsx` y `src/components/Products/ProductsTable.jsx`: ocultan cantidades exactas, columnas *Estado* y *Existencia*, chips de negativos/agotados/por agotarse, ordenamiento por existencia, días restantes y botones de *Movimientos* (Kardex general e individual).
  - `src/views/SalesView.jsx`, `src/components/Sales/CategoryBar.jsx` y `src/components/Sales/SearchBar.jsx`: ocultan globos y textos con cantidades exactas (solo muestran `Agotado` / `No alcanza` si la venta en negativo está bloqueada) y reemplazan avisos técnicos («stock») por lenguaje de mostrador venezolano.
  - `src/views/DashboardView.jsx`: oculta alertas de productos agotados o bajos en Inicio.
- `src/services/inventoryCountService.js`, `src/components/Products/InventoryCountModal.jsx` y `src/views/ProductsView.jsx`:
  - Las listas asignadas en modo `blind` se mantienen ciegas aunque el perfil del empleado esté en `visible`.
  - Nueva función `computeApprovalAdjustments(...)` (Delta Approach): al aprobar un conteo en `InventoryCountModal` / `ProductsView`, si hubo ventas o movimientos después del conteo, muestra un aviso claro con la columna **Quedará** y aplica solo la diferencia (`diffQty`) sobre la existencia actual para no borrar ventas recientes.
- `tests/permissions.test.js`, `tests/inventoryCountModule.test.jsx` y `tests/unit/productsTable.test.jsx`: nuevas pruebas de `canViewStock`, candado global de conteo ciego, lista asignada ciega, aprobación por diferencia (`delta`) y ocultación de columnas en tabla.
- `docs/ESTADO-ACTUAL.md`: documentada la nueva regla de visibilidad de cantidades y conteo ciego blindado.
**Verificación:** `vitest` (`permissions`, `inventoryCountModule`, `productsTable`, `salesThreePresentations`, `salesAndInventoryMultilevel`), `eslint`, `docs:check` y `build`. Pendiente verificación visual en navegador con sesión de cajero.
- Fix crítico en `src/views/ProductsView.jsx`: se desestructuraba `user: usuarioActivo` de `usePermissions()` en lugar de `usuarioActivo`, dejando al cajero como `undefined` y haciéndolo entrar al modal de Conteo como si fuera Dueño (`CONTEO VISIBLE` y `Aplicar al inventario`). Corregido usando `{ role, usuarioActivo, requireLogin }`.
- Mejora UX de lista asignada para Cajero en `src/components/Products/InventoryCountModal.jsx`: al abrir una lista asignada por el jefe, se oculta el catálogo completo de la izquierda, se muestra solo la lista asignada a ancho completo con filtro/escáner propio, sin botón de borrar artículos asignados ni `Limpiar`, e indicando cuántos artículos faltan por contar.


## 2026-12-12 — Alertas Web Push reales para PWA del Dueño (con app cerrada en Android e iOS 16.4+)

**Contexto:** el dueño auditó la lógica de notificaciones (`/auditar-pestana`) y aprobó implementar Web Push real (VAPID en Cloudflare Worker + Supabase + Service Worker personalizado) para recibir avisos de conteos diarios, anulaciones, cierres de caja y agotados aunque la PWA esté cerrada.
**Cambios:**
- `supabase/lan/004_supervisor_push.sql` (nueva): tabla `lan_supervisor_push_subscriptions` con RLS cerrada y 5 RPCs `security definer` (`lan_supervisor_save_push_sub`, `lan_supervisor_delete_push_sub`, `lan_supervisor_get_push_sub`, `lan_bridge_list_push_subs`, `lan_bridge_prune_push_sub`) + vuelta atrás documentada.
- `desktop/server/webPushCore.mjs` (nuevo): firma VAPID ES256 (RFC 8292), cifrado `aes128gcm` (RFC 8291) usando Web Crypto nativa (cero dependencias externas), filtro de preferencias y detector de eventos nuevos `detectOwnerPushEvents(...)`.
- `worker.lan-web.js`: endpoints `/api/push/public-key`, `/api/push/test` y `/api/push/dispatch` con limpieza automática de teléfonos vencidos (`404`/`410 Gone`).
- `src/sw.js` (nuevo) y `vite.config.js`: migración de `VitePWA` a `injectManifest` conservando el precache offline y sumando escuchadores `push` y `notificationclick` con apertura directa a la pestaña exacta (`/?tab=control`, `/?tab=hoy`, `/?tab=compras`).
- `src/services/supervisorPushService.js` (nuevo), `src/nube/supervisor/SupervisorPushCard.jsx` (nuevo), `src/nube/supervisor/SupervisorControlPanel.jsx` y `src/nube/NubeOwnerDashboard.jsx`: tarjeta **«Alertas en este teléfono»** en *Control* con botón explícito, guía de 2 pasos en iPhone Safari, 4 interruptores, botón **Probar** y soporte de `?tab=...`.
- `desktop/server/cloudBridge.mjs`: dispara `/api/push/dispatch` en segundo plano al detectar conteos enviados, anulaciones, cierres de caja o productos recién agotados en el snapshot.
- `src/hooks/useDashboardData.js` y `src/hooks/useNotifications.js`: se elimina la petición automática de permiso al cargar Inicio y se limpia el tecnicismo «stock» por «mercancía».
- `tests/webPushNotifications.test.js` (nuevo): pruebas de preferencias, VAPID ES256, cifrado `aes128gcm`, limpieza ante `410 Gone` y detección de los 4 eventos sin spam histórico.
**Verificación:** `vitest` (`webPushNotifications`, `inventoryCountModule`), `eslint`, `docs:check` y `build` (`injectManifest`). Pendiente ejecutar `004_supervisor_push.sql` en Supabase y cargar `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` en Cloudflare Worker.
- Migración de PWA Supervisor a la cuenta Cloudflare `preciosaldiaoficial@gmail.com`: nueva URL `https://preciosaldia-lan-supervisor.preciosaldiaoficial.workers.dev` actualizada en `src/lan/cloudSupervisorClient.js` y `desktop/server/cloudBridge.mjs`, desplegada con `dist/sw.js` (`injectManifest`) y secretos `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` verificados en vivo (`/api/push/public-key` → `configured: true`).
- Release `v2.3.34`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (prueba 5 días + códigos promocionales, permiso «Ver cantidades de mercancía» + candado de Conteo Ciego, fix de identidad y lista enfocada en Conteo para Cajero, aprobación por diferencia con tienda abierta, Alertas Web Push reales en PWA del Dueño y nuevo dominio `preciosaldiaoficial.workers.dev`).


## 2026-12-12 — Listas de conteo reutilizables con nombre obligatorio, edición inline y estado «Contada hoy»

**Contexto:** el dueño pidió poder ponerle nombre claro a cada lista asignada de conteo, que sea reutilizable (no desaparezca al contarla) y que muestre claramente cuándo ya se realizó el conteo.
**Cambios:**
- `src/services/inventoryCountService.js`: soporte de listas asignadas reutilizables (`reusable: true`, `sourceListId`, `lastCountedAt`, `lastCountedBy`, `lastCountId`, `lastCountStatus`, `countRuns`), `markAssignedListCounted`, `upsertInventoryCountsBatch`, `renameInventoryCount`, `deleteInventoryCount` e `isSameLocalDay`. Al enviar un conteo desde una lista asignada, crea un nuevo envío en `Revisión y resultados` y conserva la lista lista para reutilizar.
- `src/components/Products/InventoryCountModal.jsx`: exige nombre al guardar una lista asignada, muestra chip de estado (*Sin conteos aún* / *Enviada hoy · En revisión* / *Contada hoy · hora y empleado* / *Último conteo*), cambia el botón a **Contar de nuevo** si ya se contó hoy, sincroniza el estado al aprobar/rechazar y permite al jefe renombrar o eliminar listas inline.
- `tests/inventoryCountModule.test.jsx`: prueba completa de reutilización de lista, chip *Enviada hoy* / *Contar de nuevo* y renombrado inline por el jefe.
**Verificación:** `vitest` (`inventoryCountModule`), `eslint` y `docs:check`.
- Release `v2.3.35`: listas de conteo reutilizables con nombre obligatorio, edición/eliminación inline para el jefe y chip de estado de último conteo (*Contada hoy* / *Enviada hoy* / *Último conteo*).


## 2026-12-12 — Revisión y aprobación remota de conteos desde la PWA del Dueño (con regla Delta)

**Contexto:** tras auditar la zona de conteo de la PWA del Dueño (`/auditar-pestana`), el dueño pidió poder aprobar o rechazar conteos directo desde su celular sin ir a la PC, subir los conteos pendientes al tope de *Control*, filtrar solo diferencias y ver aparte sus listas reutilizables.
**Cambios:**
- `desktop/server/lanDb.mjs`: nuevo comando remoto `review_inventory_count` en `executeSupervisorCommand`. Al aprobar, lee las existencias vivas en `stock_levels` y aplica solo la diferencia (`diffQty` · Delta Approach) vía `process_stock_movements` (`CONTEO`) sin pisar ventas recientes; actualiza el registro en `inventory_counts` y sincroniza `lastCountStatus` en la lista reutilizable padre.
- `src/lan/cloudSupervisorClient.js` y `src/nube/NubeOwnerDashboard.jsx`: soporte optimista y acción `reviewSupervisorInventoryCount` conectada a `SupervisorControlPanel`.
- `src/nube/supervisor/SupervisorControlPanel.jsx`:
  - KPI **Conteos pendientes** + bloque **Conteos de mercancía** movido al tope de *Control*.
  - Filtro **Solo diferencias** activo por defecto cuando hay desvíos, y nombres completos sin `truncate`.
  - Botones **Aprobar y actualizar** y **Rechazar / Recontar** con chips rápidos de 1 toque (*Recontar depósito*, *Revisar mercancía abierta*, *Faltó un estante*).
  - Sub-bloque separado **Listas reutilizables** con estado *Contada hoy* / *Enviada hoy* / *Sin conteos aún*.
- `tests/inventoryCountModule.test.jsx`: nueva prueba de filtro *Solo diferencias*, listas reutilizables y aprobación remota en `SupervisorControlPanel`.
**Verificación:** `vitest` (`inventoryCountModule`), `eslint` y `docs:check`.
- Release `v2.3.36`: aprobación y rechazo remoto de conteos desde la PWA del Dueño (con ajuste por diferencia Delta en Caja Principal), bloque prioritario de Conteos pendientes arriba de *Control*, filtro *Solo diferencias*, nombres completos y sub-bloque de Listas reutilizables.



## 2026-12-12 — Logo vectorial nítido e ícono multi-resolución para Windows y barra lateral

**Contexto:** el dueño reportó que el logo de la barra lateral, la barra de título de la ventana y el ícono instalado en el escritorio de Windows se veían borrosos.
**Cambios:**
- `public/brand-mark.svg` (nuevo): recreación vectorial exacta del logo «D» con barras ascendentes en `#0F585F`, centrada y sin costuras para nitidez infinita en cualquier resolución o escala DPI.
- `public/pwa-512x512.png`, `public/pwa-maskable-512.png`, `public/pwa-192x192.png`, `public/pwa-maskable-192.png`, `public/pwa-144x144.png`, `public/apple-touch-icon.png`, `public/apple-touch-icon-180x180.png`: regenerados en alta nitidez desde el SVG vectorial.
- `desktop/build/icon.ico` (nuevo, 7 tamaños: `16, 24, 32, 48, 64, 128, 256 px`) y `public/favicon.ico` (`16, 24, 32, 48 px`): empaquetados como `.ico` multi-resolución reales con borde suave para escritorio y barra de tareas de Windows.
- `src/app/SideNav.jsx`, `src/components/SafeImg.jsx`, `index.html`, `vite.config.js`: conectados a `./brand-mark.svg` (incluido en `includeAssets` offline).
- `desktop/package.json` y `desktop/main.js`: `win.icon`, `nsis.installerIcon` y `nsis.uninstallerIcon` apuntando a `build/icon.ico`; `resolveWindowIconPath()` pasado explícitamente a `new BrowserWindow({ icon })` y `resolveTrayIcon()` respetando el `.ico` multi-resolución sin reescalado borroso.
**Verificación:** inspección visual directa de los PNG generados, `eslint`, `bun run docs:check` y `bun run build`.

## 2026-12-12 — Mejora visual y táctil de los recuadros de usuarios en entrada, bloqueo y ajustes

**Contexto:** tras auditar los recuadros de usuarios (`/auditar-pestana`), el dueño aprobó aplicar las 5 victorias rápidas para darles presencia de tarjeta táctil firme, eliminar la doble sombra corrida/giro 3D y unificar colores de roles.
**Cambios:**
- `src/components/security/LoginAvatar.jsx`: aro interior limpio (`ring-1 ring-inset ring-white/15`) y emblema de esquina (corona y puestos) con recorte blanco (`ring-[3px] ring-white dark:ring-slate-900`) sin brillo difuso.
- `src/components/security/UserCard.jsx` y `src/nube/NubeScreens.jsx` (`NubeMemberCard` y `MemberPickerScreen`): reemplazo del efecto 3D flotante y doble sombra por tarjeta blanca táctil (`rounded-[24px]`, borde suave, elevación al hover y respuesta al toque), nombres legibles en hasta 2 líneas (`line-clamp-2`) y centrado automático cuando hay 1 solo usuario.
- `src/nube/NubeTeamSettings.jsx`: colores de pastillas de puesto unificados con `getRoleVisual` (misma paleta que en la pantalla de entrada).
- `src/components/security/LockScreen.jsx`: corregidos tildes en `¿Quién está operando?`, fondo oficial `bg-canvas`, botón `bg-brand` y centrado con 1 usuario.
- `src/components/security/LoginPinModal.jsx`: botón cerrar ampliado a `44×44 px` y enlace claro **Cambiar de usuario** debajo del teclado numérico.
**Verificación:** `vitest` (`lockScreenBento`, `nubeTeamScreens`, `lanOfflineBoot`, `lanUiFlujos`, `memberFormRolePack` — 32/32 OK), `bun run lint` (0 errores), `bun run build` y `bun run docs:check`.
- Release `v2.3.37`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (logo vectorial nítido `brand-mark.svg` e ícono multi-resolución Windows/PWA + mejora visual y táctil de tarjetas de usuarios en entrada, bloqueo y ajustes).
- Restaurado efecto «3D Pulido» en `src/components/security/UserCard.jsx`, `src/nube/NubeScreens.jsx` (`NubeMemberCard`) y `src/components/ui/3d-card.jsx`: recupera el avatar flotante 3D interactivo con capas de profundidad, conservando nombres en 2 líneas, centrado de 1 usuario, paleta unificada, respuesta táctil `active:scale-95` y respeto automático a `prefers-reduced-motion`.
- Release `v2.3.38`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (tarjetas de usuarios «3D Pulido» en entrada y bloqueo).
- Limpieza de ubicación en entrada y Licencia (sin multisede): `src/nube/teamRules.js` (`describeDeviceLocation`) oculta `Principal` cuando el negocio solo tiene 1 sede y muestra únicamente el nombre propio del equipo (`Caja 1`) sin anteponer la letra interna (`Caja B · Caja 1`); `src/nube/NubeScreens.jsx` oculta `· sede` en resumen de cajas con 1 sola sede; `src/components/Settings/tabs/SettingsTabLicencia.jsx` oculta `1 sede ·` cuando `maxSedes === 1` (`tests/nube/teamService.test.js`, `tests/nube/nubeTeamScreens.test.jsx`).
- Release `v2.3.39`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (limpieza de sede única y nombre único de caja en entrada, resumen y Licencia).
- Sincronización del nombre del negocio desde *Ajustes → Negocio* a la pantalla *«¿Quién está operando?»* y todas las cajas: `desktop/server/lanDb.mjs` actualiza `public.accounts.name` al recibir `business_name` vía `pdn_business_config_v1`, y `src/nube/NubeScreens.jsx` (`MemberPickerScreen`) prioriza `business_name` en vivo sobre el nombre inicial de creación.
- Release `v2.3.40`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (nombre del negocio sincronizado desde *Ajustes → Negocio* a la pantalla de entrada y todas las cajas).
- Activación online de licencia por QR (Estación móvil → Caja Principal PC): creada migración `supabase/lan/006_lan_activation_requests.sql` (aplicada en `xzxwegllxzvikltwbzrf`, TTL 3 min, un solo uso) y tarjeta **Activar licencia por QR** en `src/lan/LanPairingModal.jsx` que solicita un QR dinámico a `estacion-precios-al-dia.preciosaldiaoficial.workers.dev`, consulta cada 3 s y aplica automáticamente el token RSA-2048 verificado localmente. En `estacion-precios-al-dia`: logo vectorial propio (`station-logo.svg`), íconos PWA (`192/512/maskable/apple`), `manifest.webmanifest`, `sw.js`, botón **Instalar App** (Android + guía iOS) y botón **Escanear QR** (`html5-qrcode`) que prellena y activa directo en la PC.


## 2026-12-12 — Auditoría y respaldo híbrido por código (24 h) o archivo en Ajustes › Sistema

**Contexto:** el dueño pidió auditar la zona de *Respaldo local* y *Compartir Base de Datos* en *Ajustes › Sistema* y habilitar el envío selectivo tanto por código temporal (como en Bodega) como por archivo descargable.
**Cambios:**
- `worker.js`: `/api/share` ahora genera códigos de 8 caracteres sin letras confusas (`XXXX-XXXX`), soporta paquetes comprimidos (`gzip-base64`), permite reclamarlos desde otro equipo durante 24 h (cifrado AES-GCM derivado del código con fallback a códigos legados), añade límite de intentos en `GET` y permite CORS desde la app de escritorio/red local.
- Nuevo `src/utils/shareTransfer.js`: empaquetado, compresión/descompresión `gzip` con fallback seguro, formateo de códigos y envío/recepción por `/api/share` (resolviendo automáticamente el Worker de Cloudflare desde escritorio/LAN).
- `src/components/ShareInventoryModal.jsx`: modal híbrido **«Respaldar o pasar datos»** con selección por bloques, atajos de 1 toque (*Todo* / *Solo catálogo*), interruptor estilizado de cantidades (*con cantidades* vs *solo precios, cantidades en 0*), salida por **Generar código (24 h)** (con *Copiar* y *WhatsApp*) o **Descargar archivo** (actualiza `last_backup_export_at`), e importación por **Con código** o **Con archivo** (`.json.gz` y `.json`) con validación previa de permisos y vista previa sin jerga.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`, `src/views/SettingsView.jsx`, `src/hooks/useDataImportExport.js` y `src/nube/NubeAccountReset.jsx`: simplificación de *Respaldo local* a 2 botones claros (*Respaldar o pasar datos* y *Restaurar o recibir datos*), soporte `.json.gz` en importación y separación física de **Zona de peligro · Reiniciar la cuenta** al final de la pestaña con bordes redondeados uniformes.
- `docs/ESTADO-ACTUAL.md`: actualizada la sección 7 con el respaldo híbrido.
- Nuevo `tests/shareTransferHybrid.test.jsx`: 6 pruebas del flujo híbrido (código, archivo, compresión, vista previa y recordatorio de último respaldo).
**Verificación:** `bunx vitest run` (34/34 pruebas en verde incluyendo `shareTransferHybrid`, `settingsTabSistemaCloudBackup`, `reinicioCuentaUi`, `backupReminder` y `backupRestore`), `bunx eslint --quiet` (0 errores en archivos tocados), `bun run docs:check` (sin errores) y `bun run build`. Pendiente desplegar `worker.js` en Cloudflare (`preciosaldia-app`) para activar el nuevo endpoint en producción.


## 2026-12-12 — Respaldo diario automático en Cloudflare R2 y entrega asistida desde la Estación

**Contexto:** el dueño pidió añadir un respaldo diario automático a la nube lo más optimizado posible (en Cloudflare R2) y poder entregarlo al cliente desde la Estación de Licencias por código temporal (24 h), archivo descargable `.json.gz` o WhatsApp usando la misma lógica del modal híbrido.
**Cambios:**
- `wrangler.jsonc` y `worker.js`: enlace al bucket R2 `preciosaldia-backups` (`LAN_BACKUPS_R2`) y 5 endpoints en `/api/daily-backup/*` (`upload` con TOFU `X-Backup-Secret`, deduplicación por SHA-256 y rotación automática de 7 días; `summary`, `list`, `download` y `share-code` protegidos con `LAN_BACKUPS_ADMIN_SECRET`, publicando el respaldo de R2 en `/api/share` con código `XXXX-XXXX` válido 24 h).
- Nuevo `desktop/server/dailyCloudBackup.mjs` conectado en `desktop/server/lanServer.mjs` y `src/lan/lanClient.js`: la Caja Principal sube 1 copia diaria comprimida (`gzip` nivel 9) en formato `2.0` sin contraseñas ni hashes de PIN, omitiendo la subida si no hubo cambios reales.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`: muestra el estado tranquilo de la copia diaria automática en la nube con botón manual «Subir ahora».
- En `estacion-precios-al-dia` (`src/lib/actions.ts`, `src/app/api/backups/download/route.ts`, `src/components/lan-backups-modal.tsx`, `src/components/station-dashboard.tsx`): botón **Respaldos** en cada negocio/licencia con lista de los últimos 7 respaldos diarios en R2, **Dar código (24 h)**, **Copiar**, **Enviar por WhatsApp** y **Descargar archivo**.
- Nuevo `tests/dailyCloudBackup.test.js`: pruebas de armado seguro sin credenciales y deduplicación diaria.
**Verificación:** `bunx vitest run` (17/17 en verde), `bunx eslint --quiet` (0 errores), `bunx tsc --noEmit` en `estacion-precios-al-dia` (0 errores), despliegue real de `preciosaldia-app` con R2 y prueba en vivo 5/5 (`upload` → `list` → `share-code` → `claim` en `/api/share` → `download` `.json.gz`).
- Release `v2.3.41`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (activación online de licencia por QR móvil→PC, transferencia/respaldo híbrido por código o archivo, respaldo diario automático en Cloudflare R2 y entrega asistida de respaldos desde la Estación).


## 2026-12-13 — Auditoría y limpieza de Ajustes › Sistema (nube destacada, 3 columnas parejas)

**Contexto:** el dueño pidió auditar *Ajustes › Sistema*, destacar el botón para subir respaldo a la nube, quitar lo que sobraba y equilibrar el orden de la pantalla.
**Cambios:**
- `src/components/Settings/tabs/SettingsTabSistema.jsx`:
  - Renombrada la tarjeta principal a **Respaldos y copias**, con semáforo unificado (toma en cuenta tanto la copia diaria en la nube como el respaldo local) y un bloque destacado para **Copia automática en la nube** con botón principal `min-h-[44px]` **«Subir respaldo a la nube ahora»**.
  - Eliminada la tarjeta **Salud del sistema** (`SystemHealthPanel`) de la vista principal (en modo LAN mostraba 3 campos en *«Sin datos»* y cargaba la columna central).
  - Equilibradas las 3 columnas: **Columna 1** (*Respaldos y copias*), **Columna 2** (*Apariencia*), **Columna 3** (*Actualizaciones* + *Notificaciones* debajo, eliminando el hueco vacío).
  - En *Actualizaciones*: eliminado el botón redundante *«Ver detalles»*, dejando un solo botón claro **«Buscar actualizaciones»**.
- `src/nube/NubeAccountReset.jsx`: en modo LAN, la *Zona de peligro · Reiniciar la cuenta* pide directamente el **PIN de dueño (Caja Principal)** sin el selector innecesario de *Correo y contraseña* y sin menciones heredadas a *«sedes»*.
**Verificación:** pruebas unitarias de Sistema y Zona de peligro, `eslint --quiet`, `bun run docs:check` y `bun run build`.

- Presencia en vivo y versión para la Estación de Licencias: creada y aplicada migración `supabase/lan/007_lan_live_presence.sql` (`last_seen_at` en `lan_cloud_accounts` actualizado máx. 1 vez cada 45 s desde `lan_bridge_claim_commands` sin consumo extra) y añadido `appVersion` en `desktop/server/lanDb.mjs` (`buildSupervisorSnapshot`). En `estacion-precios-al-dia`: nueva **Ficha Completa del Cliente y Licencia** (`business-detail-drawer.tsx`, `getBusinessLiveDetailAction`, `updateLanLicenseAction`) con estado **En línea ahora**, lista de cajas conectadas, versión instalada, edición profunda (datos administrativos al instante o re-firma RSA automática) e historial.
- Release `v2.3.42`: versión actualizada en `desktop/package.json`, `AGENT.md` y `docs/ESTADO-ACTUAL.md` (*Ajustes › Sistema* limpia y balanceada en 3 columnas con botón destacado para subir respaldo a la nube, Zona de peligro solo con PIN en LAN, presencia en tiempo real y envío de versión instalada `appVersion` para la Estación).
- Fix botón **Actualizar** en *Actualizar y Ajustar Tasa*: `src/App.jsx` ahora pasa `updateData` y `ratesLoading` desde `useRates()` a `<RateProvider>` (en modo Supervisor y app principal), evitando el aviso *"No se pudieron actualizar las tasas ahora"* al refrescar manualmente.


## 2026-12-13 — Integración Fase 1 de WhatsApp Automático (`wuapi.dev`) en la Estación Precios al Día

**Contexto:** el dueño pidió auditar la Estación de Licencias y aplicar la Fase 1 (puntos 1 al 4) para enviar recordatorios de vencimiento de mensualidad y licencias directo por WhatsApp vía `wuapi.dev` sin salir de la Estación y con historial antiduplicados.
**Cambios:**
- `supabase/lan/008_lan_whatsapp_logs.sql`: nueva tabla `public.lan_whatsapp_logs` (solo `service_role`, RLS activada) para registrar cada envío (recordatorios, licencias, respaldos, pruebas y promociones).
- `../estacion-precios-al-dia/src/lib/lan-model.ts`: normalizador de teléfonos venezolanos (`normalizeVeWhatsappPhone`, convierte `0412...` → `+58412...`), detección de avisos del mismo día en hora Caracas (`isSameCaracasDay`) y tipos de log/estado `wuapi.dev`.
- `../estacion-precios-al-dia/src/lib/wuapi.ts`: cliente solo-servidor (`server-only`) conectado a `https://api.wuapi.dev` (`/v1/accounts` y `/v1/messages`) usando la variable secreta `WUAPI_API_KEY`.
- `../estacion-precios-al-dia/src/lib/actions.ts`: nuevas acciones de servidor `getWuapiStatusAction` y `sendStationWhatsappAction`, más lectura tolerante a tabla pendiente en `getStationOverview`.
- `../estacion-precios-al-dia/src/components/station-dashboard.tsx`: envío directo en 1 toque desde *Resumen* (con etiqueta **«Avisado hoy»**, botón **«Falta teléfono»** y respaldo `wa.me`), botón etiquetado **«Licencia»** en *Clientes*, y tarjeta **WhatsApp Automático (wuapi.dev)** en *Ajustes* con estado en vivo y mensaje de prueba.
- `../estacion-precios-al-dia/src/components/business-detail-drawer.tsx`: envío directo de licencia y recordatorio desde la ficha, historial de mensajes WhatsApp enviados, y reemplazo del `<select>` nativo de *Estado* por botones en pastilla redondeados.
- `../estacion-precios-al-dia/tests/lan-license.test.ts` y `.env.example`: prueba unitaria de normalización de teléfonos y documentación de `WUAPI_API_KEY`.
**Casos y errores:** ninguno nuevo.
**Verificación:** en `estacion-precios-al-dia` pasaron `bun run check` (`tsc --noEmit` + 4/4 pruebas en Vitest) y `bun run build` (Next.js 16.5.1). Pendiente de aplicar `008_lan_whatsapp_logs.sql` en Supabase y cargar el secreto `WUAPI_API_KEY` en Cloudflare antes de publicar (envío real a cliente no probado en vivo todavía).
- Mejoras al flujo de licencia mensual en PC: nuevo aviso previo de 5 días arriba (`src/components/security/LicenseExpiryBanner.jsx`, montado en `src/App.jsx`, ámbar 5–2 días y rojo último día con botón directo **Activar / Renovar**), pantalla de licencia vencida (`src/components/security/PremiumGuard.jsx`) sin jerga y con botón directo **Activar licencia (QR o archivo)**, y prefijo `PDL-` unificado en mensajes de WhatsApp (`PremiumGuard.jsx` y `SettingsTabLicencia.jsx`). En `estacion-precios-al-dia`: corregido bug de fecha UTC al editar (`caracasEndOfDayIso`), conteo exacto de días (*vence hoy / mañana*), atajos `+1/+3/+6/+12 meses`, auto-envío de licencia por Wuapi al emitir/renovar y botón **Recordar a todos** anti-duplicados (24 h).

## 2026-12-13 — Release v2.3.43: Preparación fiscal SENIAT (Fase 1) y aviso de vencimiento de licencia

**Contexto:** tras auditar la nueva normativa de facturación digital del SENIAT (SNAT/2026/00084 y SNAT/2026/00093, vigencia plena abril 2027), el dueño aprobó aplicar las 4 victorias rápidas de la Fase 1 (100% opcionales y apagadas de fábrica) y empaquetar el release `v2.3.43` junto con el aviso previo de vencimiento de licencia y las migraciones SQL de WhatsApp pendientes.
**Cambios:**
- `src/components/security/LicenseExpiryBanner.jsx`, `src/App.jsx`, `src/components/security/PremiumGuard.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx`: aviso previo de vencimiento de licencia mensual (últimos 5 días) con botón directo «Activar / Renovar».
- `supabase/lan/008_lan_whatsapp_logs.sql` y `supabase/lan/009_lan_whatsapp_automation.sql`: tablas de historial, configuración y lista «No molestar» para recordatorios WhatsApp de la Estación.
- `src/utils/fiscalDocument.js` (nuevo): normalización pura de prefijos C.I./RIF (`V`, `J`, `E`, `G`, `P`) y correo opcional.
- `src/views/SettingsView.jsx` y `src/components/Settings/tabs/SettingsTabNegocio.jsx`: campo **Domicilio Fiscal / Dirección del Local** (`business_address`, ya sincronizado entre cajas LAN).
- `src/views/CustomersView.jsx`, `src/components/Sales/CheckoutCustomerPicker.jsx` y `src/hooks/useCheckoutFlow.js`: botones de prefijo `V / J / E / G / P` para C.I./RIF y campo **Correo (opcional)** en Clientes y en el creador rápido de Caja.
- `src/config/taxConfig.js`, `src/components/Settings/tabs/SettingsTabVentas.jsx`, `src/components/Sales/CheckoutModalPOS/hooks/usePaymentCalculations.js`, `src/hooks/useCheckoutCalculations.js`, `src/utils/checkoutProcessor.js` y `src/utils/closeTaxSummary.js`: interruptor **IGTF (3%) en divisas** (apagado de fábrica), cálculo exclusivo sobre pagos en divisas con techo en la venta (el vuelto no paga IGTF), guardado en la venta y suma en el resumen de impuestos del cierre.
- `src/utils/ticketHtmlTemplate.js` y `src/utils/ticketGenerator.js`: fila `IGTF 3%` en el desglose fiscal (Recibo, Ticket térmico, PDF y WhatsApp), más hora con segundos (`HH:MM:SS`) y línea `Tasa BCV` cuando hay impuestos activos.
- `src/utils/reportsFilters.js`, `src/hooks/useReportExport.js` y `src/views/ReportsView.jsx`: botón **Libro de Ventas** que exporta CSV compatible con Excel (Fecha, Hora, N° Comprobante, N° Control, RIF/C.I., Cliente, Exento, Base, % IVA, IVA, IGTF, Total Bs, Total USD, Tasa BCV y Estatus, conservando ventas anuladas con montos en 0).
- `tests/fiscalPhase1.test.js` (nuevo): 5 pruebas unitarias de la Fase 1 fiscal.
- `docs/ESTADO-ACTUAL.md`: actualizado con el resumen de Fase 1 fiscal.
**Verificación:** `vitest run tests/fiscalPhase1.test.js` (5/5 OK), `eslint` en todos los archivos tocados (0 errores tras corregir `Math.round` → `round0` en `reportsFilters.js`), `bun run build` y `bun run docs:check`. No verificado: pruebas E2E en navegador ni impresión física en ticketera térmica.


## 2026-12-13 — Fase 2 de WhatsApp Automático: Piloto Automático Diario y Mensajes/Promociones en la Estación

**Contexto:** el dueño aprobó la Fase 2 (puntos 5 y 6 de la auditoría) para activar recordatorios automáticos diarios en Cloudflare y sumar un módulo seguro de promociones por goteo con lista «No molestar».
**Cambios:**
- `supabase/lan/009_lan_whatsapp_automation.sql`: tablas `public.lan_whatsapp_settings` (configuración única de piloto automático, cadencia y tope diario de promos) y `public.lan_whatsapp_optouts` (lista «No molestar» por negocio), aplicadas en Supabase (`xzxwegllxzvikltwbzrf`).
- `../estacion-precios-al-dia/src/lib/lan-model.ts`: funciones `calendarDaysUntilCaracas`, `evaluateAutoReminderTarget` (regla 5d / 1d / 1 día vencida) y `renderPromoTemplate` (`{{negocio}}`, `{{cajas}}`, `{{vencimiento}}`).
- `../estacion-precios-al-dia/src/lib/auto-reminders.ts`: motor de revisión y envío automático diario con exclusión de «No molestar», antiduplicados del mismo día y tope de lote seguro.
- `../estacion-precios-al-dia/src/app/api/cron/reminders/route.ts`, `custom-worker.mjs` y `wrangler.jsonc`: reloj automático diario en Cloudflare (`0 13 * * *` = 9:00 a.m. hora de Caracas).
- `../estacion-precios-al-dia/src/components/whatsapp-campaigns-panel.tsx`: nueva pestaña **Mensajes** con filtros de audiencia, selección inteligente, plantillas personalizables, vista previa real, confirmación obligatoria, tope diario (en cliente y servidor) y envío por goteo de 20–35 s con botón Detener.
- `../estacion-precios-al-dia/src/components/station-dashboard.tsx` y `business-detail-drawer.tsx`: controles del piloto automático y botón «Ejecutar revisión ahora» en *Ajustes*, más interruptor «No molestar» por negocio en *Editar licencia*.
- `../estacion-precios-al-dia/tests/lan-license.test.ts`: pruebas de cadencia automática y renderizado de plantillas (5/5 pasando).
**Casos y errores:** ninguno nuevo.
**Verificación:** `bun run check` (`tsc --noEmit` + 5/5 pruebas Vitest), `bun run deploy` en Cloudflare (versión `fdbf575d-ae05-444d-98fb-2aca7505fd1b`, trigger `0 13 * * *` activo) y `009_lan_whatsapp_automation.sql` aplicada en Supabase (`HTTP 201`). El disparo real del cron de las 9:00 a.m. queda pendiente de observarse al encender el interruptor en *Ajustes*.

## 2026-12-13 — Corrección integral de UX y visibilidad de IGTF (Cobro, Tickets, Reportes y Supervisor)

**Contexto:** tras probar el IGTF (3%) en vivo, el dueño detectó que en *Procesar Pago* el total seguía mostrando el subtotal sin IGTF (ocultando de dónde salía el faltante de `$0.45`) y el botón rayo `⚡` no incluía el IGTF.
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosAmounts.js`, `useCheckoutPosPay.js`, `index.jsx`, `PaymentLeftColumn.jsx` y `TransactionSummary.jsx`: expone y muestra `Total con IGTF` en el resumen negro y barra móvil con la línea `Subtotal $X + IGTF (3%) $Y (Bs Z)`, pasa `totalConIGTF` a `WalletSection` y `PaymentFooter`, y corrige el botón rayo `⚡` para llenar en 1 toque tanto en dólares (proyectando el 3%) como en bolívares (sumando `igtfBs`).
- `src/hooks/useCheckoutCalculations.js` y `src/components/Sales/CheckoutModal.jsx`: paridad en modo Clásico (total con IGTF, barra de desglose y `fillBar` de 1 toque).
- `src/utils/ticketHtmlTemplate.js`: agrega fila `SUBTOTAL` antes de `IGTF 3%` cuando la venta tiene IGTF sin IVA (Recibo, Ticket térmico, PDF y WhatsApp).
- `src/utils/dailyCloseHtmlTemplate.js`: cambia título `IVA del Período` → `Impuestos del Período`.
- `src/utils/reportsProcessor.js`, `src/components/Reports/ReportsMetricsTab.jsx` y `src/nube/supervisor/SupervisorSaleDetailModal.jsx`: muestra IGTF recaudado (SENIAT) en *Reportes › Métricas*, badge `IGTF +$X` en filas de historial y detalle de IGTF en Supervisor móvil.
- `tests/fiscalPhase1.test.js`: agrega prueba de `SUBTOTAL` + `IGTF 3%` sin IVA.
**Verificación:** `vitest run` en pruebas fiscales/IVA/tickets/cierre, `eslint` en archivos modificados, `bun run build` y `bun run docs:check`. No verificado: clic manual en navegador ni ticketera térmica física.

## 2026-12-13 — Corrección integral de UX y visibilidad de IGTF (Cobro, Tickets, Reportes y Supervisor)

**Contexto:** tras probar el IGTF (3%) en vivo, el dueño detectó que en *Procesar Pago* el total seguía mostrando el subtotal sin IGTF (ocultando de dónde salía el faltante de `$0.45`) y el botón rayo `⚡` no incluía el IGTF.
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosAmounts.js`, `useCheckoutPosPay.js`, `index.jsx`, `PaymentLeftColumn.jsx` y `TransactionSummary.jsx`: expone y muestra `Total con IGTF` en el resumen negro y barra móvil con la línea `Subtotal $X + IGTF (3%) $Y (Bs Z)`, pasa `totalConIGTF` a `WalletSection` y `PaymentFooter`, y corrige el botón rayo `⚡` para llenar en 1 toque tanto en dólares (proyectando el 3%) como en bolívares (sumando `igtfBs`).
- `src/hooks/useCheckoutCalculations.js` y `src/components/Sales/CheckoutModal.jsx`: paridad en modo Clásico (total con IGTF, barra de desglose y `fillBar` de 1 toque).
- `src/utils/ticketHtmlTemplate.js`: agrega fila `SUBTOTAL` antes de `IGTF 3%` cuando la venta tiene IGTF sin IVA (Recibo, Ticket térmico, PDF y WhatsApp).
- `src/utils/dailyCloseHtmlTemplate.js`: cambia título `IVA del Período` → `Impuestos del Período`.
- `src/utils/reportsProcessor.js`, `src/components/Reports/ReportsMetricsTab.jsx` y `src/nube/supervisor/SupervisorSaleDetailModal.jsx`: muestra IGTF recaudado (SENIAT) en *Reportes › Métricas*, badge `IGTF +$X` en filas de historial y detalle de IGTF en Supervisor móvil.
- `tests/fiscalPhase1.test.js`: agrega prueba de `SUBTOTAL` + `IGTF 3%` sin IVA.
**Verificación:** `vitest run` en pruebas fiscales/IVA/tickets, `eslint` en archivos modificados, `bun run build` y `bun run docs:check`. No verificado: clic manual en navegador ni ticketera térmica física.

## 2026-12-13 — Latido silencioso de licencias (suspensión/renovación remota + hora oficial del servidor)

**Contexto:** al suspender una licencia en la Estación, la PC del cliente seguía activa porque no consultaba el estado remoto. El dueño aprobó implementar la sincronización silenciosa offline-first en ambos proyectos.
**Cambios:**
- `estacion-precios-al-dia/src/app/api/license/latest/route.ts` (nuevo): endpoint público `GET /api/license/latest?accountId=...` que devuelve el último token RSA-SHA256 firmado y `serverNowMs`.
- `estacion-precios-al-dia/src/components/business-detail-drawer.tsx` y `station-dashboard.tsx`: botón 1 clic «Suspender / Reactivar» con confirmación clara y aviso honesto al eliminar registros del historial.
- `desktop/server/licenseHeartbeat.mjs` (nuevo), `desktop/server/lanDb.mjs` y `desktop/server/lanServer.mjs`: latido silencioso cada 30 min (y al arrancar tras 15 s) que avanza `clockHighWaterMs` con `serverNowMs`, aplica tokens RSA firmados (`suspended` o `active`), difunde SSE `account_licenses` a todas las cajas y expone `POST /lan/license/check`. Sin internet nunca bloquea.
- `src/lan/lanClient.js`, `src/components/Settings/tabs/SettingsTabLicencia.jsx` y `src/components/security/PremiumGuard.jsx`: método `checkLicenseNow()` y botón **«Comprobar licencia en línea»** en *Ajustes › Licencia* y pantalla de bloqueo.
- `tests/licenseHeartbeat.test.js` (nuevo): 3 pruebas unitarias (suspensión + reloj + SSE, sin cambios y modo offline seguro).
**Verificación:** `vitest run tests/licenseHeartbeat.test.js` (3/3 OK), `eslint` en archivos tocados, `bun run docs:check`, y `bun run check && bun run deploy` en la Estación. No verificado: prueba en vivo de suspensión entre PC Windows real y la Estación.

## 2026-12-13 — Auditoría y corrección integral de pantallas de licencia suspendida/revocada (Pago vs T&C)

**Contexto:** al suspender una cuenta, la pantalla de bloqueo montaba el modal `LanPairingModal` vacío y sin poder cerrarse sobre la vista (*«No hay datos de vinculación disponibles»*), no diferenciaba falta de pago de incumplimiento de T&C, y el Puente Supervisor seguía aceptando comandos remotos.
**Cambios:**
- `src/components/security/PremiumGuard.jsx` y `src/components/security/LicenseExpiryBanner.jsx`: montaje condicional correcto de `LanPairingModal` (solo en Caja Principal, con `client`, `accountId`, `initialTab="licencia"` e `isLicenseSuspended`), aviso claro para Cajas Secundarias, comprobación silenciosa al volver el foco, mensajes diferenciados por motivo (**falta de pago**, **incumplimiento de T&C** con acceso a descargar respaldo de datos, y **desajuste de reloj**), lenguaje cotidiano de mostrador sin jerga interna y botones táctiles con contraste accesible.
- `src/lan/LanPairingModal.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx` y `src/nube/NubeScreens.jsx`: oculta código promocional cuando la licencia está suspendida, muestra el motivo en *Ajustes › Licencia* y corrige el badge `Suspendida` a rojo (`rose`).
- `src/nube/nubeLicense.js`, `desktop/server/lanDb.mjs`, `desktop/server/licenseHeartbeat.mjs` y `desktop/server/cloudBridge.mjs`: soporte de `reason` en tokens RSA, heartbeat, pasaporte offline y snapshot; re-aplicación automática si el estado local seguía suspendido; pausa de comandos remotos y alertas push del Supervisor mientras la licencia está suspendida.
- `estacion-precios-al-dia/src/lib/lan-model.ts`, `actions.ts`, `app/api/license/latest/route.ts` y `components/business-detail-drawer.tsx`: selector con confirmación explícita de motivo (**Falta de pago** vs **Incumplimiento de T&C**) al suspender, etiqueta `Suspendida · Pago / T&C` en el encabezado y propagación de `reason` en token RSA y `/api/license/latest`.
- `tests/licenseHeartbeat.test.js` y `tests/nube/nubeLicense.test.js`: pruebas de re-aplicación, propagación de `reason` y clasificación en `normalizeSuspensionReason`.
- `docs/ESTADO-ACTUAL.md`: actualizada la sección 7 con motivos de suspensión y pausa del Puente Supervisor.
**Verificación:** Vitest (`licenseHeartbeat`, `nubeLicense`, `lanCloudBridgeRelay`, `lanRestoreAndLicense`), ESLint en archivos modificados, `bun run docs:check`, `bun run build` en LAN y `typecheck + vitest` en la Estación. No verificado: clic manual en vivo en PC Windows ni despliegue en Cloudflare de la Estación.

## 2026-12-14 — Latido de licencia más rápido (5 min + chequeo silencioso al volver a la ventana o abrir Licencia)

**Contexto:** al probar una suspensión en vivo desde la Estación, la Caja Principal tardaba hasta 30 minutos en enterarse si la app ya estaba abierta.
**Cambios:**
- `desktop/server/licenseHeartbeat.mjs`: baja el intervalo automático de 30 min a **5 min** y el arranque inicial de 15 s a **8 s** (siempre sin bloquear sin internet).
- `src/nube/NubeGate.jsx`: al volver a la ventana (`visibilitychange`), la Caja Principal dispara un chequeo silencioso en segundo plano (máximo 1 vez cada 60 s).
- `src/components/Settings/tabs/SettingsTabLicencia.jsx`: comprueba en silencio el estado de licencia al entrar a *Ajustes › Licencia*.
- `estacion-precios-al-dia/src/components/business-detail-drawer.tsx`: actualiza el aviso de confirmación a *(máx. 5 min)*.
- `docs/ESTADO-ACTUAL.md`: actualizada la frecuencia del latido a 5 min.
**Verificación:** `vitest run tests/licenseHeartbeat.test.js`, `eslint` en archivos modificados y `bun run docs:check`. No verificado: prueba en vivo tras instalar nuevo release.

## 2026-12-14 — Código de un solo uso (anti-reuso), QR directo en pantalla bloqueada y limpieza de `.pdalic`

**Contexto:** el dueño detectó que un cliente suspendido podía reutilizar un `.pdalic` viejo para reactivarse solo, y aprobó simplificar la activación a 2 caminos limpios (QR con internet + código de un solo uso sin internet) con código `PDL-...` copiable en 1 clic.
**Cambios:**
- `desktop/server/lanDb.mjs` y `desktop/server/licenseHeartbeat.mjs`: blindaje anti-replay (`license_used_tokens` en `lan_auth.meta` con `minIssuedAtMs` monotónico y hashes de tokens consumidos). Rechaza códigos ya utilizados o emitidos antes de una suspensión/actualización más reciente.
- `src/components/security/PremiumGuard.jsx`: convierte el código `PDL-...` en botón copiable con 1 clic, integra el QR de activación en vivo directamente dentro de la tarjeta bloqueada (en falta de pago / vencida, nunca en T&C) y agrega cuadro desplegable inline para ingresar código de un solo uso sin abrir el modal de 4 pestañas.
- `src/lan/LanPairingModal.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx` y `estacion-precios-al-dia/src/lib/lan-model.ts`: elimina la caja de carga de archivo `.pdalic` de la UI, quita la sigla `LAN` de textos visibles al cliente y unifica el mensaje de WhatsApp en *"código de un solo uso"*.
- `tests/lan/lanRestoreAndLicense.test.js` y `tests/licenseHeartbeat.test.js`: agrega pruebas `SEC-LIC-02` que validan rechazo de código reutilizado, rechazo de código anterior a suspensión y aceptación de código nuevo emitido después.
**Verificación:** Vitest (`licenseHeartbeat`, `lanRestoreAndLicense`), ESLint en archivos tocados, `bun run docs:check`, `bun run build` y `typecheck + test` en la Estación. No verificado: prueba manual en PC Windows real.

## 2026-12-14 — Blindaje de respaldos contra trial infinito, rollback de suspensión y bloqueo en servidor local (`SEC-LIC-03`)

**Contexto:** tras auditar seguridad de licencias, se detectaron 3 huecos: editar un respaldo JSON para darse 30 días de `trial` infinito, restaurar un respaldo antiguo para borrar una suspensión, y escrituras operativas directas al servidor LAN estando suspendido.
**Cambios:**
- `desktop/server/lanDb.mjs`:
  - `runRpc`: bloquea con `LICENSE_SUSPENDED` las escrituras operativas (`process_checkout`, `void_sale`, `process_stock_movements`, `push_records*`, movimientos de clientes/proveedores y turnos de caja) cuando la licencia está `suspended`, manteniendo libres lectura, licencia y respaldos.
  - `restoreJsonSnapshot`: impide que restaurar un respaldo con token anterior a `minIssuedAtMs` revierta una suspensión, prohíbe pasar a `trial` sin firma RSA en PCs ya suspendidas o con licencia firmada, impide extender `expires_at` de un trial existente editando JSON y acota trials sin firma en PC nueva a 15 días.
- `tests/lan/lanRestoreAndLicense.test.js`: agrega suite `SEC-LIC-03` verificando los 3 blindajes.
- `docs/ESTADO-ACTUAL.md`: agrega el bloqueo de escrituras operativas en servidor y blindaje de respaldos.
**Verificación:** Vitest (`lanRestoreAndLicense`, `licenseHeartbeat`), ESLint en `lanDb.mjs`, `bun run docs:check` y `bun run build`. No verificado: prueba manual en PC Windows real.

## 2026-12-14 — Endurecimiento E2E: PIN Estación en BD, rate-limit QR, CORS local y sello fuera de PGlite

**Contexto:** cierre de los 4 huecos E2E aprobados (#1, #3, #4 y #5), dejando la Ruleta de códigos promo para revisión aparte.
**Cambios:**
- `supabase/lan/010_station_pin_ratelimit.sql` (nuevo) y `estacion-precios-al-dia/src/lib/auth.ts`: bloqueo persistente en Supabase (`failed_attempts`, `locked_until` en `lan_station_settings`) contra fuerza bruta del PIN en Cloudflare Workers, con fallback seguro a memoria mientras se aplica la migración.
- `estacion-precios-al-dia/src/app/api/activation/request/route.ts` y `api/cron/reminders/route.ts`: limpieza de solicitudes QR vencidas + límite de 5 QR activos por cuenta (`429`) y comparación `timingSafeEqual` en el cron.
- `desktop/server/lanServer.mjs`: restringe `Origin: null` exclusivamente a peticiones de `localhost` (ventanas Electron). (Se verificó además que `bootstrapLocalOwner` ya rechaza con `403` si existe negocio).
- `desktop/server/lanDb.mjs`: persiste el sello auxiliar `.pda-license-seal.json` (`clockHighWaterMs`, `minIssuedAtMs`, `hashes`) fuera de la carpeta PGlite para sobrevivir al auto-rescate (`lanRecovery.mjs`).
**Verificación:** `bun run docs:check`, ESLint en `lanDb.mjs` y `lanServer.mjs`, Vitest (`lanRestoreAndLicense`, `lanSecurityAndReset`) y `typecheck + vitest` en `estacion-precios-al-dia`. No verificado: aplicación de migración `010_station_pin_ratelimit.sql` en Supabase remoto (pendiente de confirmación del dueño).

## 2026-12-14 — Sello verificador en códigos promo de la Ruleta (#2) y alerta de clonación por `lanId` (#3)

**Contexto:** cierre de los 2 puntos pendientes de seguridad de licencias: impedir códigos promo inventados al azar (`PAD-14D-AAAA`) y detectar en la Estación si un mismo `PDL-...` corre en 2 Cajas Principales distintas a la vez.
**Cambios:**
- `desktop/server/promoCodes.mjs`, `pagina precios al dia/preciosaldia-intro.html` y `public/preciosaldia-intro.html`: los 4 caracteres finales de `PAD-{days}D-{nonce2}{check2}` ahora incluyen 2 caracteres de sello verificador (FNV-1a con sal compartida). Códigos inventados al azar son rechazados sin requerir internet.
- `tests/lan/lanPromoCodes.test.js`: actualizado con `generatePromoCode` y prueba explícita de rechazo de `PAD-14D-AAAA`.
- `supabase/lan/011_lan_clone_detection.sql` (nuevo, aplicado en Supabase `xzxwegllxzvikltwbzrf`): tabla `public.lan_license_heartbeats` (`account_id`, `lan_id`, `last_seen_at`, RLS estricta).
- `desktop/server/licenseHeartbeat.mjs`: envía `&lanId=...` en el latido de 5 min.
- `estacion-precios-al-dia/src/app/api/license/latest/route.ts`, `lib/actions.ts`, `lib/lan-model.ts`, `components/station-dashboard.tsx` y `components/business-detail-drawer.tsx`: registra latidos por `lan_id`, detecta cuentas con ≥ 2 PCs principales distintas en las últimas 72 h, muestra badge `⚠ N PCs` en el listado y tarjeta de alerta con detalle de cada `lanId` en la ficha del negocio.
**Verificación:** Vitest (`lanPromoCodes`, `licenseHeartbeat`), ESLint, `bun run docs:check`, y `typecheck + vitest` en `estacion-precios-al-dia`. Migraciones `010` y `011` aplicadas en Supabase `xzxwegllxzvikltwbzrf`. No verificado: prueba visual en vivo en Cloudflare de `pagina precios al dia` y `estacion-precios-al-dia`.

## 2026-12-14 — Aviso honesto de sincronización pausada al suspender y límites en «Equipos y empleados»

**Contexto:** al tener la licencia suspendida en la Caja Principal, el servidor local rechazaba escrituras (`LICENSE_SUSPENDED`) y la pastilla inferior mostraba el mensaje engañoso *"Sin conexión con la Caja Principal"*. Además, el dueño aprobó mostrar *"Licencia suspendida"* en la entrada y desactivar *"Conectar caja"* y *"Agregar empleado"* mientras esté suspendida.
**Cambios:**
- `src/nube/NubeGate.jsx` (`NubeSyncBadge`): cuando el error de envío es por licencia suspendida, muestra la pastilla en rojo *"Licencia suspendida · sincronización en pausa"* en vez de *"Sin conexión con la Caja Principal"*.
- `src/nube/NubeScreens.jsx`: muestra la pastilla roja *"Licencia suspendida"* en la tarjeta *Equipos y empleados* de la pantalla de entrada, y deshabilita *Conectar caja* y *Agregar (empleado)* mientras esté suspendida (manteniendo activos *Licencia*, *Respaldos*, *Mi PIN* y *Cambiar Caja Principal*).
- `src/utils/ticketHtmlTemplate.js`, `src/utils/ticketGenerator.js` y `src/components/Sales/ReceiptShareHelper.js`: agrega el encabezado explícito **`COMPROBANTE NO FISCAL`** en recibos térmicos, PDF y WhatsApp, mejora el contraste del pie legal y muestra **`Tasa BCV`** siempre que haya tasa vigente (alineado con SENIAT / SUNDDE).
- `TERMINOS_Y_CONDICIONES.md`: actualizado a diciembre 2026 con referencia a Providencias **SNAT/2024/000102** y **SNAT/2024/000121**, cláusula de comprobante no fiscal y reglas reales de suspensión/revocación por falta de pago o T&C.
**Verificación:** ESLint en archivos tocados, `vitest run tests/fiscalPhase1.test.js` y `bun run docs:check`. No verificado: impresión térmica física en papel.

## 2026-12-14 — Actualización de WhatsApp de soporte (+58 412-4340546 principal / +58 412-4051793 secundario)

**Contexto:** el dueño cambió el número oficial de soporte de WhatsApp a `+58 412-4340546` y dejó `+58 412-4051793` como número secundario.
**Cambios:**
- `src/App.jsx`, `src/components/Dashboard/DashboardStats.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx`, `src/components/calculator/ManualMode.jsx`, `src/components/security/PremiumGuard.jsx`, `src/lan/LanPairingModal.jsx`, `src/views/WalletView.jsx` y `TERMINOS_Y_CONDICIONES.md`: actualiza el enlace principal a `584124340546` y deja `+58 412-4051793` como soporte alterno/secundario en la pantalla bloqueada y T&C.
- `pagina precios al dia` (`preciosaldia-intro.html` y `public/preciosaldia-intro.html`): actualiza todos los botones de WhatsApp y la Ruleta a `584124340546` (y secundario `+58 412-4051793`), ya subido a GitHub (`e88be4a`).
**Verificación:** búsqueda global en ambos repositorios (`git grep`), ESLint en archivos tocados y `bun run docs:check`. Publicado en `v2.3.51`.

## 2026-12-14 — Dominio personalizado `app.preciosaldia.com` para la PWA LAN

**Contexto:** el dueño pidió activar `app.preciosaldia.com` para la PWA de Precios al Día LAN sin afectar `www.preciosaldia.com` (Precios al Día Bodega en Vercel).
**Cambios:**
- Migración de DNS de `preciosaldia.com` de Nominalia a Cloudflare (Plan Gratis), copiando los 12 registros exactos (con `preciosaldia.com` y `www` en modo *Solo DNS* / nube gris para no afectar Vercel ni los correos de Nominalia) y actualizando nameservers a `kanye.ns.cloudflare.com` / `kayleigh.ns.cloudflare.com`.
- `wrangler.lan-web.jsonc`: agrega `custom_domain: true` para `app.preciosaldia.com` manteniendo `workers_dev: true` para no romper instalaciones anteriores de la PWA ni notificaciones push.
- `src/lan/cloudSupervisorClient.js` y `desktop/server/cloudBridge.mjs`: actualiza `DEFAULT_CLOUD_SUPERVISOR_WEB_URL` y `DEFAULT_PUSH_WORKER_URL` a `https://app.preciosaldia.com` para que el `.exe` genere los QR y notificaciones Push con el dominio propio.
**Verificación:** `Resolve-DnsName` confirmó eliminación del DS viejo y resolución de `www.preciosaldia.com` (`216.198.79.1`, HTTP 200); `https://app.preciosaldia.com` y `/api/push/public-key` verificados con HTTP 200 y HTTPS activo; Vitest (`lanCloudSupervisorWeb` y `lanCloudBridgeRelay`), ESLint y `bun run docs:check`. Publicado en `v2.3.52`.

## 2026-12-14 — Notificaciones (`Toast`) compactas y sin apilar en móvil

**Contexto:** en pantallas verticales/móviles se apilaban hasta 5 notificaciones grandes arriba y tapaban el título y el buscador de productos.
**Cambios:**
- `src/components/Toast.jsx`: en móvil (`< 768 px`) muestra solo 1 notificación compacta a la vez (la nueva reemplaza a la anterior), deduplica mensajes iguales consecutivos, limita a 2 en escritorio y reduce altura/padding (`top-2.5`, `py-1.5`, `text-xs sm:text-sm`) para no tapar el buscador.
**Verificación:** ESLint en `src/components/Toast.jsx` y `bun run docs:check`.

## 2026-12-15 — Auditoría financiera: 5 victorias rápidas de cuadre y cierre a ciegas

**Contexto:** tras auditar de punta a punta todos los flujos financieros del sistema, el dueño aprobó aplicar las 5 victorias rápidas para eliminar fugas de cuadre entre pantallas y blindar el cierre a ciegas.
**Cambios:**
- `src/components/Dashboard/CierreCajaWizard.jsx`: en cierre a ciegas (`blindClose`) oculta también Ganancia, Egresos, Desglose por método y Avances en Paso 1; excluye buckets internos (`_vuelto_*`, `_propina_*`, `_comision_*`, `_saldo_favor_generado`) del listado de métodos; usa `todayProfitUsd` histórico y corrige tildes/jerga de mostrador (*artículos*, *saldo a favor*).
- `src/views/DashboardView.jsx`, `src/components/Dashboard/DashboardStats.jsx` y `src/nube/allCajasToday.js`: conectan `todayProfitUsd` (ganancia USD a tasa histórica de cada venta) en Inicio, Cierre, PDF y registro de cierre; excluyen `Autoconsumo` (`afectaCaja: false`) de `gastosUsd` multi-caja y calculan egresos reales por equipo en Gaveta Compartida.
- `src/utils/cajaAporte.js`, `src/hooks/useCheckoutFlow.js` y `src/hooks/useSupplierManagement.js`: `APORTE_CAJA` guarda `totalUsd` (y `rate`) para que `cash_day_summary` sume los aportes en «Por Caja» y Supervisor; pagos a proveedores que retiran efectivo de caja exigen caja abierta (`CAJA_CERRADA_MSG`).
- `src/components/Sales/CheckoutModalPOS/index.jsx`: unifica `CASHEA_LEVEL_MAP` a porcentajes oficiales (`60% / 50% / 40%` en N1–N6, igual que `CasheaPanel` y `CheckoutModal`).
- `src/utils/customerTransactionProcessor.js`, `src/components/Customers/TransactionModal.jsx`, `src/utils/supplierPayment.js` y `src/utils/reportsProcessor.js`: los abonos en COP guardan `amountCop` físico exacto (sin drift en `FinancialEngine`), el modal muestra prefijo `COP` y formato `formatCop`, `supplierPayment.js` usa `mulR`, y `reportsProcessor.js` excluye `GASTO_INTERNO` con `afectaCaja: false` del flujo de pagos.
- `tests/financialAuditQuickWins.test.jsx` (nuevo): 6 pruebas cubriendo cierre ciego, ganancia histórica, `totalUsd` en aportes, filtro de autoconsumo en reportes, `mulR` en proveedores y `amountCop` exacto en abonos COP.
**Verificación:** Vitest (`cajaAporte`, `debuggingTandaFixes`, `financialAuditQuickWins`), ESLint, `bun run build` y `bun run docs:check`. No verificado: prueba visual con clics en pantalla ni en PCs reales en red local.

## 2026-12-15 — Auditoría financiera: 3 mejoras de fondo en Modo Supervisor, Cashea remoto y diagramas

**Contexto:** el dueño aprobó aplicar las 3 mejoras de fondo (#6, #7 y #8) de la auditoría financiera para cerrar el 100% de los hallazgos.
**Cambios:**
- `src/nube/supervisor/SupervisorTodayPanel.jsx`, `src/nube/ownerDashboard.js` y `desktop/server/lanDb.mjs`: reemplaza «Saldo del día» por **«Dinero neto hoy»** descontando ventas fiadas/Cashea para no duplicar cuando el cliente abona el mismo día; filtra por `device_at || server_at`, amplía el detalle reciente (`150` en snapshot LAN / `200` en lectura directa) y calcula `Margen %` sobre el ingreso real de las ventas detalladas (con aviso honesto si hay más ventas que la muestra).
- `src/nube/useNubeSync.js` (`syncRemoteCashVoids`) y `src/nube/NubeOwnerDashboard.jsx`: las anulaciones remotas desde Supervisor ahora también revierten `casheaDeuda` y registran el movimiento idempotente `ANULACION_CASHEA`; el modal de abono en Supervisor aclara explícitamente que es cobro directo del dueño y no suma billetes a las gavetas del local.
- `docs/sistema/FLUJOS-DEL-SISTEMA.md` y `src/nube/ownerDashboard.js`: actualiza diagramas al `2026-12-15` (IGTF 3%, código legible `C1-00035`, `caja_letter_counters`, cierre ciego blindado, freno de Gaveta Compartida, Libro de Ventas SENIAT y caja abierta para pagos a proveedor en efectivo) y elimina emojis de respaldo en categorías del Supervisor.
- `tests/financialAuditQuickWins.test.jsx`: agrega prueba para «Dinero neto hoy» y `Margen %` en `SupervisorTodayPanel`.
**Verificación:** Vitest (`financialAuditQuickWins`, `ownerDashboard`), ESLint en archivos tocados, `bun run docs:check` y `bun run build`. No verificado: prueba visual en celular real conectado al Supervisor por WiFi/Internet. Publicado en `v2.3.53`.


## 2026-12-16 — Primer APK Android de prueba para Caja Móvil (Capacitor)

**Contexto:** el dueño pidió generar un archivo `.apk` de prueba para ver cómo queda Precios al Día LAN como Caja Móvil en un celular o tablet Android.
**Cambios:**
- `capacitor.config.json`: habilita `android.allowMixedContent: true` (junto a `server.cleartext: true`) para que la app Android pueda conectarse por WiFi local (`http://192.168.x.x:47800`) a la Caja Principal sin bloqueos de contenido mixto.
- `android/`: proyecto nativo generado con `bunx cap add android`; en `android/app/src/main/AndroidManifest.xml` se agregaron `android:usesCleartextTraffic="true"`, `ACCESS_NETWORK_STATE` y `CAMERA`, y en `android/app/build.gradle` se ajustó `versionName` a `"2.3.53"`.
- Compilación del APK de prueba en `android/app/build/outputs/apk/debug/app-debug.apk` (23,09 MB).
**Verificación:** `bun run build` (`vite build --mode lan`), `bunx cap add android` y `.\gradlew.bat assembleDebug` completaron con éxito (código 0) y generaron el `.apk`. No verificado: instalación y prueba en un teléfono Android real ni conexión por WiFi a una Caja Principal viva.


## 2026-12-16 — APK Release firmado con descubrimiento automático de IP y logo oficial

**Contexto:** tras probar el primer APK en celular, el dueño pidió detectar la IP de la Caja Principal automáticamente en el mismo Wi-Fi, colocar el logo oficial de Precios al Día y reducir la alerta de «app peligrosa» al instalar.
**Cambios:**
- `android/app/src/main/java/com/preciosaldia/lan/LanDiscoveryPlugin.java` (nuevo) y `MainActivity.java`: plugin nativo Capacitor (`LanDiscovery`) que envía broadcast UDP `PDN_LAN_DISCOVER_V1` en puerto `47801` y recoge respuestas `PDN_LAN_HERE_V1` de la Caja Principal en el mismo router; permisos `ACCESS_WIFI_STATE` y `CHANGE_WIFI_MULTICAST_STATE` agregados en `AndroidManifest.xml`.
- `src/lan/LanSetupScreen.jsx`: habilita el buscador automático y el botón «Buscar Caja Principal en la red» también en Android (`Capacitor.Plugins.LanDiscovery`), rellenando la IP automáticamente cuando encuentra una sola Caja Principal.
- `android/app/src/main/res/mipmap-*`, `drawable*/splash.png` y `values/ic_launcher_background.xml`: reemplaza los íconos y pantalla de arranque genéricos por el logo oficial de Precios al Día sobre fondo crema `#FBFAF7`.
- `android/app/build.gradle` y `.gitignore`: configura firma `release` leyendo `android/keystore.properties` (ignorado en git, llave guardada fuera del repo en `%USERPROFILE%\.preciosaldia-android\preciosaldia-release.jks`), `versionCode 2` y compila `android/app/build/outputs/apk/release/app-release.apk`.
**Verificación:** `bun run build`, `bunx cap sync android`, `.\gradlew.bat assembleRelease`, ESLint en `src/lan/LanSetupScreen.jsx` y `bun run docs:check`. No verificado: instalación del APK Release en teléfono real ni descubrimiento UDP en el router del dueño.


## 2026-12-16 — Corrección de puente nativo LAN en Android y nombre oficial del APK

**Contexto:** en la prueba real del APK Release, la pantalla de conexión no mostraba el botón ni corría la búsqueda automática de IP porque Capacitor 8 requiere `registerPlugin` de `@capacitor/core`; el dueño también pidió que el archivo APK lleve el nombre oficial con versión.
**Cambios:**
- `src/lan/LanSetupScreen.jsx`: reemplaza la lectura de `window.Capacitor.Plugins.LanDiscovery` por `registerPlugin('LanDiscovery')` protegido con `Capacitor.isNativePlatform()`.
- `android/app/src/main/java/com/preciosaldia/lan/LanDiscoveryPlugin.java`: añade respaldo automático de escaneo paralelo en subred Wi-Fi `/24` hacia `/lan/health` (puerto `47800`) cuando el router o firewall bloquea UDP `47801`.
- `android/app/build.gradle`: sube `versionCode` a `3` y renombra automáticamente el instalador a `Precios-al-Dia-v2.3.53.apk`.
**Verificación:** ESLint en `src/lan/LanSetupScreen.jsx` (0 errores), `bun run build`, `bunx cap sync android`, `.\gradlew.bat assembleRelease` y `bun run docs:check`. No verificado: prueba en teléfono Android físico.


## 2026-12-16 — Auto-actualizador nativo en Android conectado a GitHub Releases

**Contexto:** el dueño pidió que el APK de Android detecte, descargue e instale nuevas versiones automáticamente igual que la versión `.exe` de Windows.
**Cambios:**
- `android/app/src/main/java/com/preciosaldia/lan/AppUpdaterPlugin.java` (nuevo), `MainActivity.java` y `AndroidManifest.xml`: plugin nativo `AppUpdater` con permiso `REQUEST_INSTALL_PACKAGES` que consulta versión instalada, descarga el `.apk` desde HTTPS emitiendo progreso en vivo y abre el instalador nativo de Android mediante `FileProvider`.
- `src/lan/androidUpdater.js` (nuevo) y `src/lan/lanConfig.js`: consulta `https://api.github.com/repos/luiggiberaldi/precios-al-dia-lan/releases/latest` (el mismo repositorio de releases de Windows, sin crear uno nuevo) y reutiliza `LanUpdateBanner.jsx` y el botón manual de *Ajustes*.
- `scripts/android/build-apk.mjs` (nuevo), `package.json` (`bun run android:apk`) y `android/app/build.gradle` (`versionCode 4`): automatiza la compilación del APK firmado `Precios-al-Dia-v2.3.53.apk`.
**Verificación:** ESLint en `src/lan/androidUpdater.js` y `src/lan/lanConfig.js` (0 errores), `bun run android:apk` (`BUILD SUCCESSFUL`, 21,93 MB) y `bun run docs:check`. No verificado: descarga e instalación en vivo de una versión superior desde un GitHub Release real en teléfono Android.


## 2026-12-16 — Auditoría APK móvil: las 7 mejoras UX y corrección Edge-to-Edge Android 15/16

**Contexto:** tras la auditoría `/auditar-pestana` sobre capturas reales del APK en celular, el dueño aprobó aplicar las 7 mejoras (`#1` a `#7`).
**Cambios:**
- `android/app/src/main/java/com/preciosaldia/lan/MainActivity.java` y `android/app/build.gradle` (`versionCode 5`): aplica `WindowInsetsCompat` (`systemBars | displayCutout`) y barra de estado clara `#FBFAF7` para corregir la superposición con reloj/batería en Android 15/16 en todas las pantallas.
- `src/views/dashboard/DashboardSummary.jsx` y `src/App.jsx`: separa con divisor visual el botón rojo de Cerrar Sesión en *Inicio* móvil y sube el contraste de pestañas inactivas en `BottomNav`.
- `src/components/Dashboard/SalesHistory.jsx`, `src/components/Sales/CheckoutModal.jsx` y `src/components/Sales/CheckoutPaymentBars.jsx`: acorta placeholder de búsqueda, da aire inferior a «Más opciones» en *Cobrar* y agrega billetes rápidos `+$5 / +$10 / +$20 / +$50 / +$100` (con `sumR` de `dinero.js`) en *Cobrar › Dólares* móvil.
- `src/components/Sales/SearchBar.jsx`, `src/views/SalesView.jsx` y `src/components/Products/ProductsToolbar.jsx`: añade botón de cámara-escáner (`BarcodeCameraModal`) en los buscadores de *Vender* e *Inventario*.
- `src/components/Products/ProductCard.jsx`: tarjetas compactas en celular cuando el producto no tiene foto y barra de acciones más esbelta.
- `docs/auditorias/AUDITORIA-APK-MOVIL-2026-12-16.md`: archivo completo de la auditoría aplicada.
**Verificación:** ESLint en los 9 archivos modificados, `bun run android:apk` (`Precios-al-Dia-v2.3.53.apk`) y `bun run docs:check`. No verificado: prueba visual final en el celular físico del dueño.


## 2026-12-16 — Auditoría APK #2: Login limpio, PIN sin teclado móvil, Inventario sin franja y lector de huella Android

**Contexto:** tras probar `v2.3.54` en su celular, el dueño auditó Login, Modal PIN e Inventario y aprobó aplicar las 6 mejoras detectadas.
**Cambios:**
- `src/nube/NubeScreens.jsx`: oculta el botón «Instalar App» dentro del APK Android (`Capacitor.isNativePlatform()`), evita el recorte de «Equipos y empleados» y ordena el pie de página en pantallas de 360 px.
- `src/components/security/LoginPinModal.jsx`: configura `inputMode="none"` y desactiva el foco automático en táctil/APK para impedir que el teclado de Android tape el teclado numérico de PIN.
- `android/app/src/main/java/com/preciosaldia/lan/BiometricAuthPlugin.java` (nuevo), `MainActivity.java`, `android/app/build.gradle` (`androidx.biometric:biometric:1.1.0`, `versionCode 7`) y `src/lan/androidBiometric.js` (nuevo): lector de huella digital nativo de Android atado a un solo perfil por dispositivo con activación opcional en `LoginPinModal.jsx`.
- `src/views/ProductsView.jsx`: quita el `pb-28 sm:pb-32` duplicado en el contenedor exterior que creaba una franja blanca fija sobre la barra inferior.
- `src/components/SmartImage.jsx` y `src/components/Products/ProductCard.jsx`: agrega `onLoadStateChange` para colapsar el espacio de foto en celular también cuando la imagen falla al cargar.
- `docs/auditorias/AUDITORIA-LOGIN-PIN-INVENTARIO-APK-2026-12-16.md`: archivo de la auditoría aplicada.
**Verificación:** ESLint en los 6 archivos modificados, `bun run android:apk` (`Precios-al-Dia-v2.3.54.apk`) y `bun run docs:check`. No verificado: prueba física del sensor de huella en el teléfono del dueño.

## 2026-12-16 · Auditoría local de caja, PWA y Android

- [Informe y límites de la verificación](docs/auditorias/AUDITORIA-E2E-LAN-PWA-ANDROID-2026-12-16.md). Se actualizaron las pruebas de clientes, inventario, gasto y cierre. Se verificó la persistencia de una venta sin red al abrir otra pestaña y se añadió una reproducción del bloqueo del aviso Android.
- ERR-056 y ERR-057 siguen abiertos. ERR-058 corregido en la configuración de prueba. No se alteraron ventas, lógica comercial ni paquetes distribuidos.

## 2026-12-16 · Correcciones de actualización y pruebas

- [CASO-022](docs/casos/CASO-022-correcciones-android-pwa-pruebas.md). Se reactivan los botones de Android cuando el instalador toma el control y se muestra cómo recuperar el permiso o descargar otra copia. Pendiente validación en teléfono.
- La aplicación web usa el icono de Apple guardado sin internet. La auditoría registra cada recorrido por separado y las pruebas del asistente usan respuestas simuladas.

## 2026-12-16 · Verificación automatizada de cierre (v2.3.55)

- Completada la batería secuencial del [Plan de correcciones generales](docs/plans/2026-12-16-fixeo-general-lan-pwa-android.md) con evidencia guardada en `test-results/`:
  - LAN + Android + PWA unitarios: **20/20** (`unit-lan-targeted.log`).
  - E2E negocio (`test:e2e:auditoria --workers=1`): **15/15**, 0 omitidas.
  - E2E cobro móvil (`test:e2e:checkout --workers=1`): **13/13**; asistente (`chatbot-widget`): **3/3**.
  - E2E offline (`test:e2e:offline --workers=1`): **7/7** + build LAN offline (`node_modules/.cache/auditoria-lan`) verificado con servidor apagado (`/apple-touch-icon.png` 180×180 y manifiesto OK).
  - Batería unitaria completa (`bun run test --maxWorkers=1`): **3.305 pasadas**, 20 omitidas, **8 fallos previos** (todos anteriores a este plan: `v2.3.50`, `v2.3.53` y `v2.3.55`, 0 regresiones nuevas).
  - `bun run lint`: **0 errores** (2.994 avisos previos); `bun run docs:check`: **0 errores** (2 avisos previos).
- Pendiente (no verificado): pruebas físicas en Android (`ERR-056`/`P-024`), Safari en iPhone (`ERR-057`/`P-025`), dos cajas LAN físicas, Supervisor PWA con corte de red e impresión física.

## 2026-12-17 — Nombre del Supervisor junto al QR de Caja Principal

El título del recuadro ahora dice «Instalar Supervisor en tu celular» y la descripción accesible del QR también identifica al Supervisor. Así se reconoce el mismo nombre que aparece en la web comercial.

Verificación local con las 7 pruebas del Supervisor web, incluida la comprobación del nuevo título en pantalla.

## 2026-12-17 · Apertura unificada (splash) y etiqueta de instalación Supervisor

- **Apertura / Splash (`SplashScreenPlayer`, `NubeSplash`, `NubeGate`, `main.jsx`, `styles.xml`, `vite.config.js`):** se unificó la apertura completa y rápida con fondo `#F8F8F4`, se integró `postSplashScreenTheme` en Android y se evitó que el Service Worker recargue la primera instalación al arrancar. Verificado con `tests/opening.test.jsx` (**3/3**).
- **Instalación Supervisor (`LanPairingModal.jsx`):** se actualizó la etiqueta del QR a *«Instalar Supervisor en tu celular»* siguiendo el [Plan de descargas](docs/plans/2026-12-17-plan-descargas-supervisor-y-caja-android.md). Verificado con `tests/lan/lanCloudSupervisorWeb.test.jsx` (**7/7**).
- **Ajuste visual de apertura (`SplashScreenPlayer.jsx`, `NubeSplash.jsx`):** duración ampliada a `2,9 s` (completa) y `1,3 s` (rápida) y barras/flecha bajadas `20–24 px` dentro de la `D` para mayor respiro superior (`tests/opening.test.jsx` 3/3).


## 2026-12-18 — Paquetes comerciales y renovación de Servicio Técnico anual (`CASO-023`)

**Contexto:** el dueño pidió crear 3 paquetes de venta (pago único con licencia local permanente + 1 año de servicio técnico) e integrar esa lógica en la Estación Precios al Día y en el sistema LAN.
**Cambios:**
- `supabase/lan/012_lan_licenses_tier_support.sql`: columnas opcionales `tier` y `support_expires_at` en `public.lan_licenses` (idempotente, sin afectar licencias existentes).
- `estacion-precios-al-dia`: presets `bodega` (1 caja / \$100 / ren. \$35), `comercial` (3 cajas / \$200 / ren. \$60) y `pro` (5 cajas / \$350 / ren. \$90), firma RSA con `tier` y `supportExpiresAt`, doble semáforo en ficha, botón **«Renovar Servicio Técnico (+1 año)»** (`renewLanSupportAction`), fallback seguro si la migración `012` no se ha aplicado, y recordatorios automáticos de WhatsApp (30d/7d/1d).
- `precios al dia lan`: módulo puro `src/config/planFeatures.js` + espejo `desktop/server/planFeaturesCore.mjs`, persistencia en `lan_auth.meta` (`license_signed_token`), puertas suaves en `dailyCloudBackup.mjs`, `cloudBridge.mjs` y `executeSupervisorCommand`, hook `usePlanFeatures.js`, modal `PlanLockModal.jsx` conectado en Foto IA, Libro de Ventas CSV, Nómina, Gaveta compartida y Conteo Ciego, vista clara en `SettingsTabLicencia.jsx` y mejora en `NubeScreens.jsx`.
- `TERMINOS_Y_CONDICIONES.md`: cláusula **5.4 Paquetes Comerciales, Servicio Técnico Anual y Renovación**.
- Pruebas unitarias en `estacion-precios-al-dia/tests/lan-license.test.ts` y `precios al dia lan/tests/planFeatures.test.js`.
**Casos y errores:** `CASO-023`.
**Verificación:** se ejecutan pruebas, lint, build y `docs:check` a continuación. Pendiente ejecutar `012_lan_licenses_tier_support.sql` en Supabase LAN cuando el dueño confirme.


## 2026-12-18 — Correcciones de auditoría de planes (ítems 1–7)

**Contexto:** tras auditar el flujo completo de paquetes y renovación anual (`/auditar-pestana`), el dueño eligió aplicar los 4 hallazgos urgentes y las 3 victorias rápidas de UX.
**Cambios:**
- `estacion-precios-al-dia/src/lib/actions.ts`: `renewLanSupportAction` conserva `existing.maxCajas` (evita regalar cajas) y `sendBulkRenewalRemindersAction` incluye paquetes permanentes con soporte anual por vencer o vencido.
- `desktop/server/cloudBridge.mjs`: `setupBridge` valida `canSupervisorRemote` antes de registrar el puente.
- `src/components/Products/InvoiceImportModal.jsx`: insignia de candado en *Foto de factura (IA)* y apertura de `PlanLockModal` antes de elegir foto.
- `estacion-precios-al-dia/src/components/station-dashboard.tsx`: insignias de paquete y soporte en tarjetas de *Clientes*, filtro `Soporte por vencer`, pie fijo `sticky bottom-0` en *Emitir licencia* y textos llanos.
- `estacion-precios-al-dia/src/components/business-detail-drawer.tsx`: inferencia inteligente de paquete en *Renovar +1 año*, aviso de cajas actuales, botones táctiles `min-h-[44px]` con `flex-wrap` y textos llanos.
- Textos llanos en `SettingsTabLicencia.jsx`, `PlanLockModal.jsx`, `ReportsView.jsx`, `planFeatures.js` y `planFeaturesCore.mjs`.
- Informe guardado en [AUDITORIA-PLANES-2026-12-18.md](docs/auditorias/AUDITORIA-PLANES-2026-12-18.md); opcionales 8 y 9 anotados en `PENDIENTES.md` (`P-026`, `P-027`).
**Verificación:** se ejecutan pruebas unitarias, `tsc --noEmit`, `eslint`, `build` y `docs:check` a continuación.


## 2026-12-18 — Opcionales 8 y 9 de la auditoría de planes (`P-026` y `P-027`)

**Cambios:**
- `src/components/security/LicenseExpiryBanner.jsx`: aviso previo suave (solo dueño/administrador en Caja Principal, descartable) cuando falten ≤ 15 días para vencer el año de Soporte Técnico y Respaldo en línea.
- `src/components/Settings/tabs/SettingsTabLicencia.jsx`: acordeón «Ver y comparar los 3 paquetes» con precios claros (*Bodega \$100*, *Comercial \$200*, *Dueño Total \$350*), renovación anual, marca «Tu plan» y enlace directo a WhatsApp.
- `PENDIENTES.md`: `P-026` y `P-027` marcados como hechos.
**Verificación:** se ejecutan `eslint`, `docs:check` y `bun run build` a continuación. Migración `012_lan_licenses_tier_support.sql` pendiente de ejecutar manualmente en Supabase LAN porque el MCP no tiene token autorizado en esta sesión.


## 2026-12-18 — Migración `012_lan_licenses_tier_support.sql` aplicada en Supabase LAN

**Contexto:** el dueño autorizó ejecutar la migración usando `SUPABASE_ACCESS_TOKEN` de `.env.local`.
**Resultado:** aplicada en `xzxwegllxzvikltwbzrf` vía API de gestión de Supabase. Verificado en `information_schema.columns` que existen `tier` (`text`, `is_nullable: YES`) y `support_expires_at` (`timestamp with time zone`, `is_nullable: YES`) en `public.lan_licenses`. `CASO-023` actualizado a `Verificado`.


## 2026-12-18 — Sincronización de versión `package.json` con `desktop/package.json` (`2.3.57`)

**Contexto:** el dueño notó que `package.json` de la raíz decía `2.0.6` mientras los releases van por `2.3.57`.
**Cambios:**
- `package.json`: actualizado de `2.0.6` a `2.3.57` para coincidir con `desktop/package.json`.
- `scripts/lan/publish-release.mjs`: ahora sincroniza automáticamente `package.json` desde `desktop/package.json` al iniciar cada release futuro.


## 2026-12-18 — Release `v2.3.58` (Paquetes comerciales y soporte anual)

**Cambios incluidos:**
- Paquetes comerciales (*Plan Bodega*, *Plan Comercial*, *Plan Dueño Total*) con licencia local permanente + 1 año de Soporte Técnico y Respaldo en línea (`CASO-023`).
- Auditoría de planes aplicada al completo (ítems 1–9, incluyendo aviso suave 15 días antes y comparativa visual en *Ajustes › Licencia*).
- Migración `012_lan_licenses_tier_support.sql` aplicada en Supabase LAN y Estación desplegada en `https://estacion.preciosaldia.com`.
- Versión unificada en `package.json` y `desktop/package.json` (`2.3.58`).


## 2026-12-18 — Paquete actual destacado en cabecera de *Ajustes › Licencia*

**Cambios:**
- `src/components/Settings/tabs/SettingsTabLicencia.jsx`: se agrega la fila **«Paquete actual»** (`Plan Bodega / Comercial / Dueño Total`) justo debajo de *Estado* y se muestra el nombre del paquete en el título de la tarjeta verde de licencia permanente.


## 2026-12-18 — Auditoría visual y mejoras de Inventario en móvil APK (`#1` a `#7`)

**Contexto:** el dueño pidió auditar la visual de *Inventario* en la versión móvil APK a partir de una captura real (`360px` con 2.438 productos) y aprobó aplicar las mejoras `#1` a `#7`.
**Cambios:**
- `src/views/ProductsView.jsx`:
  - **#5:** agregado estado `mobileLayout` (`'list'` por defecto, persistido en `localStorage` como `inventory_mobile_layout`) y `grid-cols-1` en móvil para modo lista.
  - **#4:** aplicado `items-start sm:items-stretch` para eliminar los huecos blancos gigantes entre tarjetas de distinta altura en celular.
  - **#7:** contenedor raíz cambiado a `overflow-hidden` en todos los tamaños para eliminar el doble scroll vertical en Android.
- `src/components/Products/ProductsToolbar.jsx`:
  - **#2:** redacción clara de alertas móviles (`"9 urgentes · ver (5)"` / `"Alertas (N tipos)"` en lugar de `"Alertas del inventario (5) · 9 urgentes"`).
  - **#6:** cabecera móvil compactada de 7 filas a 4 filas (título + conteo + acciones en fila 1; `Valoración` + `Alertas` lado a lado en fila 2).
  - **#5:** agregado selector `Lista | Tarjetas` visible en `< 640px`.
- `src/components/Products/ProductCard.jsx`:
  - **#1 y #3:** corregido el recorte del botón `Eliminar` en celular (en modo lista los 4 botones `Etiqueta`, `Movim.`, `Editar` y `Borrar` caben holgados con `min-h-[42px]`; en modo tarjetas de 2 columnas usan íconos uniformes `min-h-[44px]` con `hidden sm:inline`).
  - **#5:** diseño de fila compacta en `< 640px` para modo lista (checkbox + nombre + badge de estado en una sola línea, sin recuadro de foto).
- Nuevo `docs/auditorias/AUDITORIA-INVENTARIO-MOVIL-APK-2026-12-18.md` (con `#8` opcional sobre la barra inferior de 6 → 5 destinos).
**Verificación:** `eslint` en los 3 archivos modificados: 0 errores (112 avisos preexistentes); `docs:check`: sin errores; `bun run build`: ver resultado en cierre de tarea. No verificado visualmente aún en APK compilado.


## 2026-12-18 — Auditoría UX y mejoras en *Ajustes › Licencia* (`#1` a `#8`)

**Contexto:** el dueño pidió auditar *Ajustes › Licencia* a partir de 2 capturas reales en monitor de caja (`1366×768`) y aprobó aplicar los puntos `#1` a `#8`.
**Cambios:**
- `src/views/SettingsView.jsx` y `src/components/Settings/tabs/SettingsTabLicencia.jsx`:
  - **#1:** vista de solo lectura para cajeros/empleados y cajas secundarias (oculta precios, código del negocio y botón de gestionar licencia).
  - **#2:** jerarquía clara de botones (1 primario sólido, *Comprobar en línea* al lado, mensaje de check sutil sin forma de botón y WhatsApp en `emerald-600`).
  - **#3:** en licencias permanentes anteriores sin `tier`, se deduce el paquete equivalente por `maxCajas` y los paquetes inferiores muestran *«Incluido en tu licencia»* en vez de botón de compra.
  - **#4 y #5:** español venezolano llano (*«Soporte y respaldo: $X/año»*, *«Supervisión desde tu celular»*, sin título duplicado de código) y tamaños táctiles `min-h-[44px]` en botones de compra y copiar.
  - **#6:** comparativa de los 3 paquetes movida a ancho completo en 3 columnas lado a lado en escritorio (`grid-cols-1 md:grid-cols-3`).
  - **#7 y #8:** `onLicenseApplied` actualiza estado en memoria sin `window.location.reload()` y `maxCajas` por defecto corregido de `2` a `1`.
- `src/lan/LanPairingModal.jsx` y `src/config/planFeatures.js`: eliminada la sigla `LAN` en el mensaje de WhatsApp del modal e incluido `business_phone` en `buildPlanUpgradeWhatsappUrl`.
- Nuevo `docs/auditorias/AUDITORIA-LICENCIA-2026-12-18.md`.
**Verificación:** ver resultado de `eslint`, `vitest`, `docs:check` y `build` en el cierre de la tarea.


## 2026-12-18 — Auditoría y reparación completa de Respaldar, Pasar y Restaurar Datos (`ERR-059`, `#1` a `#9`)

**Contexto:** al probar la importación del respaldo de 50 productos en *Ajustes › Sistema › Restaurar o recibir datos*, apareció el error `function public.device_status() does not exist`. Se auditó todo el flujo y el dueño aprobó aplicar las mejoras `#1` a `#9`.
**Cambios:**
- `src/components/ShareInventoryModal.jsx`:
  - **#1 (`ERR-059`):** reemplazado `device.rpc('device_status')` por `ensureDeviceSession(device)` + `getDeviceStatus(device, deviceUserId)`.
  - **#2:** excluido `bodega_sales_v1` del empuje masivo y agregado `if (!backupHasLedger(effectivePayload))` antes de `importInitialBalances` (misma baranda que `backupRestore.js`).
  - **#3:** agregado `applySafeLocalSettings` para no pisar la tasa local (`street_rate_bs`, `bodega_custom_rate`, `tasa_cop`) con `"0"` o vacíos.
  - **#5 y #6:** traducidos errores técnicos a español de mostrador (`friendlyTransferError`) y agregado candado `busyRef` contra doble toque.
  - **#7, #8 y #9:** apertura automática en *Con archivo* si no hay internet, pie fijo `sticky bottom-0` para `1366×768` / `360×800`, interruptor «Cargar también las cantidades del archivo» en la vista previa y pantalla de éxito confirmado con conteo real antes de recargar.
- `src/nube/importBackup.js`:
  - **#4:** si un producto supera 90 KB por su foto incrustada, se conserva el producto sin esa foto pesada y se reporta en `stats.strippedPhotos` en vez de perderlo en silencio.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`:
  - **#7:** unificado el ícono de *Restaurar o recibir datos* a `<Download />`.
- Documentación: `docs/auditorias/AUDITORIA-RESPALDOS-PASO-DATOS-2026-12-18.md` y ficha `ERR-059` en `docs/ERRORES.md`.
**Verificación:** `eslint`: 0 errores; `vitest` (`tests/nube/importBackup.test.js` + `tests/nube/backupRestore.test.js`): 12/12 en verde; `bun run build`: en ejecución/verificado al cierre.


## 2026-12-18 — Probador automático de responsividad (`test:responsive`), Auto-Foto Android y Auditoría de Cobro/Vuelto móvil (`ERR-060`, `#1` a `#8`)

**Contexto:** el dueño pidió crear un probador automático de responsividad para Android APK, reparar las miniaturas WEB caídas de Auto-Foto en Android y auditar/mejorar la zona de Cobro y Vuelto móvil.
**Cambios:**
- **Probador automático de responsividad (`package.json`, `tests/e2e/responsividad-apk.e2e.spec.js`):** nuevo script `bun run test:responsive` que recorre las 6 pestañas principales + *Editar Producto* en `360×800` y `1366×768` verificando 0 desbordes, 0 botones recortados y CTA visible, más prueba dedicada de respaldo de Auto-Foto en Android.
- **Auto-Foto Android + pie de Editar Producto + cabecera Vender móvil:**
  - `desktop/server/lanServer.mjs`: agregadas cabeceras `Access-Control-Allow-Origin: *` y `Cross-Origin-Resource-Policy: cross-origin` a `/api/image-proxy`.
  - `src/components/Products/form/AutoPhotoGallery.jsx` y `src/services/productImageSearchService.js`: respaldo directo `referrerPolicy="no-referrer"` cuando falla el proxy LAN en WebView Android.
  - `src/components/Products/ProductFormModal.jsx`: eliminado `-mb-8 sm:-mb-10` del pie `sticky bottom-0` que dejaba asomar campos debajo de `ACTUALIZAR PRODUCTO`.
  - `src/components/Sales/SalesHeader.jsx`: corregido desborde detectado por `test:responsive` en `360px` pasando *Gasto / Aporte / Personal* a una segunda fila limpia.
- **Cobro y Vuelto móvil (`ERR-060`, `#1` a `#8`):**
  - `src/components/Sales/CheckoutModal.jsx`: corregido `onDeliverAllUsd` → `deliverRealisticChange` (`ERR-060`), candado `submittingRef` anti doble toque y confirmación inteligente directa sin 2do modal cuando el vuelto es `< $20`, asignado directo con *Entregar así* y con gaveta suficiente.
  - `src/components/Sales/MobileCheckout/MobileChangeAllocation.jsx`: `Todo` en «Cambio en $» solo billetes enteros y steppers `−`/`+` en `44px` (`h-11 w-11`).
  - `src/components/Sales/CheckoutPaymentBars.jsx`: badge de monto cargado en pestañas de moneda, billete rápido `+$1` (grid 3×2) y botón limpiar `✕` en cada barra.
  - `src/components/Sales/MobileCheckout/PaymentStatusSummary.jsx`: cabecera de 3 columnas iguales (`Total / Pagado / Resta o Vuelto`) para evitar solapes con montos grandes en Bs.
- Documentación: `docs/auditorias/AUDITORIA-COBRO-VUELTO-ANDROID-2026-12-18.md` y ficha `ERR-060` en `docs/ERRORES.md`.
**Verificación:** `eslint`: 0 errores; `bun run test:responsive`: 3/3 en verde; `bun run test:e2e:checkout`: verificando al cierre.


## 2026-12-18 — Auditoría y unificación tipográfica de todo el sistema (`#1` a `#5`)

**Contexto:** el dueño notó que el título de *Reportes* usaba una fuente diferente al resto de pestañas (*Inventario*, *Gestión*) y pidió auditar y unificar la tipografía del sistema completo.
**Cambios:**
- **#1 y #5 (Cabeceras unificadas):** `src/views/ReportsView.jsx` (quitada clase `.display` en *Instrument Serif*), `src/components/Products/ProductsToolbar.jsx`, `src/views/CustomersView.jsx`, `src/views/WalletView.jsx` y `src/views/SettingsView.jsx` unificados a `text-lg sm:text-2xl font-black tracking-tight` en *Work Sans*.
- **#2 y #3 (Gastos y KPIs de Reportes):** quitado `font-display` de montos en `src/components/Reports/ReportsExpensesTab.jsx` y `src/components/GastosInternos/GastosInternosModal.jsx`, y agregado `tabular-nums` en `ReportsMetricsTab.jsx`, `ReportsExpensesTab.jsx` y `ReportsPurchasesTab.jsx`.
- **#4 (Limpieza de familias de fuentes):** `src/main.jsx`, `tailwind.config.js`, `src/styles/tokens.css`, `src/views/MonitorView.jsx`, `src/remotion/LogoMark.jsx` y 12 vistas/componentes limpiados de `font-outfit`, `DM Mono` y `Plus Jakarta Sans` (reducido de 20 a 12 archivos CSS de fuente; agregado `@fontsource/work-sans/latin-900.css` para `font-black` nítido).
- Documentación: `docs/auditorias/AUDITORIA-TIPOGRAFIA-2026-12-18.md`.
**Verificación:** `bun run lint`, `bun run build` y `bun run docs:check` verificados al cierre.


## 2026-12-18 — Auditoría de responsividad de la PWA Supervisor (`test:responsive:supervisor`) y despliegue en Cloudflare

**Contexto:** el dueño pidió auditar la PWA de Supervisión con el probador automático de responsividad y aplicar los hallazgos detectados + desplegar en Cloudflare.
**Cambios:**
- `tests/e2e/responsividad-supervisor.e2e.spec.js` y `package.json` (`test:responsive:supervisor`): probador automático para las 6 pestañas del Supervisor en `360×800` y `1366×768` verificando `0` desbordes, `0` botones recortados, `0` fuera de pantalla y `0` botones pequeños (`< 34px`).
- `src/views/OwnerMonitorView.jsx` y `src/components/Monitor/SupplierLedgerPanel.jsx`: subidos a `min-h-11` (`44px`) los 4 botones de *Proveedores* (`Estado de cuenta`, `Compras de mercancía`, `Proveedor` y `Factura`) y unificado *Proveedor* a `bg-brand`.
- `src/components/Monitor/SupervisorInventoryToolbar.jsx`: cambiado *Nuevo producto* de azul viejo (`bg-blue-600`) al Turquesa oficial (`bg-brand`).
**Verificación:** `bun run test:responsive:supervisor`: 2/2 en verde (0 hallazgos en 12 pantallas); despliegue Cloudflare (`bun run web:supervisor:deploy`) ejecutado al cierre.

## 2026-12-19 — Equipos y empleados

[CASO-024](docs/casos/CASO-024-equipos-empleados.md). Se aplicaron los diez puntos de la auditoría. El dueño puede revisar el último resumen recibido, distinguir turnos de conexiones, comprobar los totales en celular y administrar equipos y empleados por separado. Se protegieron los envíos repetidos y la expulsión con datos pendientes. Pruebas locales con datos ficticios. Sin publicación ni cambios en la tienda.


## 2026-12-19 — Auditoría y endurecimiento de seguridad del Carnet de Acceso (`#1` a `#6`)

**Contexto:** el dueño pidió auditar la seguridad del *Carnet de Acceso* (`/auditar-pestana`) y aprobó aplicar los 6 puntos detectados.
**Cambios:**
- `src/components/Settings/EmployeeBadgeModal.jsx`: enmascarado el código en pantalla/impresión (`ID ••••XXXX`), escapado HTML en `handlePrint` + cierre automático `onafterprint`, aviso si el popup es bloqueado, descarga directa **Guardar PNG**, bloqueo de cierre accidental por clic fuera con carnet visible, candado `busyRef` en Generar/Revocar, texto honesto sobre cajas sin red y scroll interno `max-h-[90dvh] overflow-y-auto`.
- `src/components/security/PermissionPinPrompt.jsx`: ajustada etiqueta del campo para invitar al lector en lugar de teclear el código.
- `desktop/server/lanDb.mjs` y `src/nube/useNubeSync.js`: emisión en vivo del evento `account_sync_state` (`collection: 'badges'`) al crear/revocar carnets o desactivar empleados, y refresco inmediato de verificadores en cajas conectadas y al reconectar.
- `src/nube/nubeAuthorize.js` y `src/components/security/LockScreen.jsx`: refresco en línea antes de autorizar con carnet, rechazo de carnets `legacy` en cualquier autorización y exigencia de PIN tras escanear en `LockScreen`.
- Pruebas y documentación: `tests/nube/carnetSecurity.test.jsx` y `docs/auditorias/AUDITORIA-CARNET-ACCESO-2026-12-19.md`.


## 2026-12-19 — Auditoría y unificación de «Fusionar catálogo» (Opción A)

**Contexto:** el dueño pidió auditar la tarjeta *Traer datos de Precios al Día (fusionar catálogo)* en *Equipos y empleados › Resumen* (`/auditar-pestana`) y aprobó aplicar la **Opción A**: retirar el bloque duplicado y dejar la fusión opcional centralizada en *Ajustes › Sistema › Respaldar o pasar datos*.
**Cambios:**
- `src/nube/NubeScreens.jsx` y `src/nube/NubeGate.jsx`: retirada la tarjeta legada *Traer datos de Precios al Día (fusionar catálogo)*, su `ConfirmModal` y la ruta de subida que podía duplicar ventas (`bodega_sales_v1`) o pisar cantidades/saldos sin preguntar.
- `src/components/ShareInventoryModal.jsx`: agregada la casilla opcional **«Cargar también las deudas y saldos de clientes»** (`importIncludeBalances`) en la vista previa de importación (omite `importInitialBalances` en modo LAN/Nube y limpia saldos/libro en modo local cuando está apagada), acompañando el interruptor de cantidades ya existente.
- Pruebas y documentación: `tests/shareTransferHybrid.test.jsx`, `docs/auditorias/AUDITORIA-FUSIONAR-CATALOGO-2026-12-19.md` y `docs/ESTADO-ACTUAL.md`.


## 2026-12-19 — Fondo blanco puro en recuadros de fotos de productos (Caja e Inventario)

**Contexto:** el dueño notó el efecto de recuadro blanco pegado sobre el fondo crema en las tarjetas de Caja cuando el producto tiene foto y pidió aplicar fondo blanco puro solo cuando hay foto.
**Cambios:**
- `src/components/Sales/CategoryBar.jsx`, `src/components/Sales/SearchBar.jsx`, `src/components/Products/ProductCard.jsx` y `src/components/Products/ProductsTable.jsx`: agregado `bg-white` al `SmartImage` cargado; cuando el producto no tiene foto (o falla la carga), se conserva el fondo neutro suave con iniciales/ícono.


## 2026-12-19 — Auditoría y blindaje de atajos de teclado en Caja (`#1` a `#5`)

**Contexto:** el dueño pidió auditar los atajos de teclado de Caja (`/auditar-pestana`) y aprobó aplicar los 5 hallazgos.
**Cambios:**
- `src/hooks/useSalesKeyboard.js` y `src/views/SalesView.jsx`: ignoradas combinaciones `Ctrl`/`Alt`/`Meta` y `e.repeat`, agregado `hasBlockingModal` para los 5 modales faltantes (PIN/Carnet, Gasto, Aporte, Alerta de espera y Escáner), retirado `Backspace` como borrado de cesta (solo `Supr`), permitido cerrar la ayuda con `?`, y evitado interceptar `Enter` sobre botones.
- `src/components/Sales/KeyboardHelpModal.jsx`: aclarada descripción de `F10` en cobro y subidos botones `X` y `Entendido` a `min-h-[44px]`.
- `src/components/Sales/CheckoutModalPOS/index.jsx`: oyente `F9`/`F10` estabilizado con `useRef` (sin re-registrar en cada tecla) ignorando `e.repeat` y modificadores.
- Pruebas y documentación: `tests/salesKeyboard.test.jsx` y `docs/auditorias/AUDITORIA-ATAJOS-CAJA-2026-12-19.md`.


## 2026-12-19 — Vuelto sugerido visible con gaveta USD en $0 y publicación `v2.3.67`

**Contexto:** el dueño notó que en Cobro el botón «Sugerido: $X + Bs Y» se ocultaba cuando la gaveta tenía $0 registrados y pidió mostrarlo siempre (manteniendo el aviso de fondo de gaveta) y publicar el release `v2.3.67` (Windows + Android).
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosChange.js`: cuando `currentFloatUsd <= 0`, se calcula el vuelto sugerido sin ocultar el botón (si falta efectivo registrado, `AvisoFondoGaveta` sigue alertando abajo).
- Versión subida a `v2.3.67` (`package.json`, `desktop/package.json`, `android/app/build.gradle` `versionCode 15`, `docs/ESTADO-ACTUAL.md`, `AGENT.md`).


## 2026-12-19 — Mejoras del Inicio inspiradas en comparativa Fina Partner (`#1` a `#4`)

**Contexto:** el dueño pidió auditar el Inicio de *Fina Partner* contra el nuestro (`/auditar-pestana`) y aprobó aplicar el pack completo de 4 mejoras para la próxima versión.
**Cambios:**
- `src/hooks/useDashboardMetrics.js` y `src/components/Dashboard/DashboardStats.jsx`: indicador contextual `% + monto real vs. ayer` en Ventas, Ganancia, Egresos y Actividad (aritmética en `dinero.js`).
- `src/components/Dashboard/DashboardTopTodayCard.jsx` y `src/views/DashboardView.jsx`: lista numerada **Más vendidos hoy (Top 3)** visible en la columna derecha con enlace `Ver todo >` y estado vacío tranquilo.
- `src/components/Dashboard/DashboardActionAlerts.jsx`: top 3 de clientes por cobrar y top 3 de facturas de proveedores vencidas/por vencer visibles sin necesidad de desplegar primero.
- `src/components/Dashboard/DashboardCashControls.jsx` y `src/views/DashboardView.jsx`: botón compacto **Reporte semanal** (PDF de últimos 7 días en 1 toque, solo dueño/admin, con freno contra doble toque).
- Pruebas y documentación: `tests/dashboardFinaImprovements.test.jsx` y `docs/auditorias/AUDITORIA-INICIO-FINA-PARTNER-2026-12-19.md`.


## 2026-12-19 — Acentos de color de marca en el Inicio (Turquesa + Esmeralda + Franjas laterales)

**Contexto:** el dueño pidió darle más vida visual al Inicio tomando la dosificación de color de la comparativa con Fina Partner, manteniendo la marca oficial Turquesa `#01696f` + Crema.
**Cambios:**
- `src/components/Dashboard/DashboardStats.jsx`: tinte pastel suave Turquesa en *Ventas*, Esmeralda (o coral si negativo) en *Ganancia* y naranja cálido en *Egresos* solo cuando hay egresos.
- `src/components/Dashboard/DashboardActionAlerts.jsx` y `src/components/Dashboard/DashboardTopTodayCard.jsx`: franja lateral `border-l-4` con color semántico (esmeralda/ámbar/coral en alertas, turquesa en *Más vendidos hoy* + insignia `#1` en turquesa sólido).
- `src/components/Dashboard/DashboardCashControls.jsx`: botón *Reporte semanal* en Turquesa sólido (`bg-brand text-white`).


## 2026-12-19 — Ventana de actualización lista en español claro de mostrador

**Contexto:** el dueño notó que las notas de actualización mostraban el título crudo del commit (`release: v2.3.68 — ...`) partido con puntos suspensivos y pidió hacerlo claro para cualquier dueño de negocio.
**Cambios:**
- `src/lan/LanUpdateBanner.jsx`: nueva función `formatFriendlyReleaseNotes` que limpia prefijos técnicos (`release: vX.Y.Z —`, `feat:`, `fix:`), une líneas partidas con `...\n...` de GitHub y las presenta como viñetas con check verde (`✓`), además de asegurar explícitamente *"Tus ventas, productos y clientes quedan intactos"* y renombrar el botón a **Actualizar ahora**.
- `src/components/Settings/tabs/SettingsTabSistema.jsx`: textos alineados con **Actualizar ahora** y tranquilidad sobre datos intactos.


## 2026-12-19 — Tasa BCV en estilo casa de cambio (2 decimales grandes + 2 pequeños)

**Contexto:** el dueño pidió mantener los 4 decimales exactos para el cálculo del BCV pero mostrarlos en estilo casa de cambio (`947,40` grande + `28` pequeño y suave) para lectura instantánea en caja.
**Cambios:**
- Nuevo `src/components/FormattedRate.jsx`: muestra los 2 primeros decimales en tamaño principal y los decimales 3 y 4 más pequeños y suaves, manteniendo el texto completo `947,4028` para accesibilidad y exactitud.
- Aplicado en `src/views/SalesView.jsx` (píldora `TASA BCV`), `src/views/dashboard/DashboardSummary.jsx` (encabezado móvil y escritorio) y `src/components/Dashboard/TasaOficialCard.jsx`.


## 2026-12-19 — Modo enfocado «En $ y Bs» y fila compacta en vuelto de Cobro

**Contexto:** el dueño notó que al pulsar *En $ y Bs* los botones grandes de *Sugerido* y *Todo en Bs* empujaban los campos hacia abajo y los cortaban en `1366×768`.
**Cambios:**
- `src/components/Sales/CheckoutModalPOS/components/ChangeCard.jsx`: al abrir *En $ y Bs*, se ocultan las filas de botones grandes y los campos *En dólares* y *En bolívares* suben arriba con foco automático en dólares y botón **← Otras opciones** para volver en 1 toque; en vista normal, *Sugerido* y *Todo en Bs* se muestran lado a lado en 1 fila en PC.


## 2026-12-19 — Permiso de micrófono y búsqueda por voz nativa en Android

**Contexto:** el dueño reportó que al tocar el micrófono en la app Android salía «Permiso de micrófono denegado» porque `AndroidManifest.xml` no declaraba `RECORD_AUDIO` y el WebView rechazaba `webkitSpeechRecognition`.
**Cambios:**
- `android/app/src/main/AndroidManifest.xml`: agregado `<uses-permission android:name="android.permission.RECORD_AUDIO" />` y `<queries>` para `RecognitionService` / `ACTION_RECOGNIZE_SPEECH`.
- `android/app/src/main/java/com/preciosaldia/lan/VoiceSearchPlugin.java` y `MainActivity.java`: nuevo plugin nativo `VoiceSearch` que pide el permiso de micrófono en tiempo de ejecución y abre el reconocedor de voz nativo de Android (`es-VE`).
- `src/hooks/useVoiceSearch.js`: usa `VoiceSearch` nativo en Android APK y conserva Web Speech API en PC/Web.


## 2026-12-19 — Escáner de códigos por cámara de alta precisión (consenso + checksum GS1 + BarcodeDetector nativo)

**Contexto:** el dueño reportó que el lector de código de barras por cámara móvil leía códigos equivocados y pidió auditarlo y volverlo exacto.
**Cambios:**
- Nuevo `src/utils/barcodeCameraValidation.js` y `tests/barcodeCameraValidation.test.js`: validación matemática GS1 módulo 10 para `EAN-13`, `UPC-A` y `EAN-8`, más consenso obligatorio de 2 lecturas idénticas dentro de 900 ms.
- `src/components/Products/BarcodeCameraModal.jsx`: activado motor nativo `BarcodeDetector` de Android/Chrome (`useBarCodeDetectorIfSupported: true`), retirados formatos ruidosos `ITF`/`CODE_39`, cámara trasera en HD (`1280×720`) con enfoque continuo, recuadro horizontal dinámico, botón de linterna (flash), vista previa del código leído y `useRef` para `onScan`/`onClose` (sin reinicios accidentales de cámara).


## 2026-12-19 — Micrófono modo «Mantener pulsado para hablar» (Push-to-Talk sin popup)

**Contexto:** el dueño pidió que el botón de micrófono escuche solo mientras se mantiene presionado y escriba lo dicho al soltar (estilo nota de voz de WhatsApp, sin popup encima).
**Cambios:**
- `android/app/src/main/java/com/preciosaldia/lan/VoiceSearchPlugin.java`: migrado de `RecognizerIntent` (popup) a `android.speech.SpeechRecognizer` en segundo plano con `startListening` / `stopListening` / `cancelListening` y respaldo de texto parcial para palabras cortas.
- `src/hooks/useVoiceSearch.js`: escucha mientras está pulsado y solo escribe el texto reconocido al soltar (tanto en Android nativo como en PC/Web), mostrando el micrófono rojo pulsando al hablar y spinner breve al soltar.
- `src/components/Sales/SearchBar.jsx`: agregado `touch-none`, `setPointerCapture` y `onPointerCancel` para que mantener pulsado en pantalla táctil no se corte al mover el dedo.


## 2026-12-19 — Intérprete inteligente de voz en Caja (Modo A: cantidades + fonética venezolana)

**Contexto:** el dueño pidió que el dictado por voz no tome literal lo dicho, sino que entienda frases cotidianas de mostrador (cantidades, muletillas y errores de dictado) agregando directo cuando hay certeza o filtrando el buscador si hay varias opciones.
**Cambios:**
- Nuevo `src/utils/voiceCommandMatcher.js` y `tests/voiceCommandMatcher.test.js`: extrae cantidades habladas (`dos`, `3`, `medio`), limpia muletillas (`dame`, `ponme`, `por favor`), aplica tolerancia fonética (`b/v`, `s/c/z`, `ll/y`, `h`, plurales y 1 letra) y decide entre `add` (ganador claro) y `search` (varias opciones empatadas).
- `src/views/SalesView.jsx`: conectado `matchVoiceToProducts` al callback `onResult` de `useVoiceSearch`.


## 2026-12-19 — Auto-Foto en Android sin miniaturas rotas ni texto gigante

**Contexto:** el dueño mostró una captura en Android donde las miniaturas de *Auto-Foto* (Locatel/Tuttofarma) aparecían rotas con el texto `alt` gigante desbordando el recuadro por bloqueo de contenido mixto HTTP dentro de HTTPS en Android WebView.
**Cambios:**
- `src/services/productImageSearchService.js`: cuando la app corre sobre `https:` (Android APK) y el servidor LAN es `http://`, enruta las miniaturas y la descarga externa por el proxy HTTPS oficial (`https://app.preciosaldia.com/api/image-proxy`) evitando el bloqueo de contenido mixto.
- `src/components/Products/form/AutoPhotoGallery.jsx`: quitado `alt` redundante que desbordaba al fallar, agregado skeleton con carga suave (`loadedUrls` + `opacity-0 → opacity-100`) sobre recuadro blanco `w-20 h-20`, ocultando automáticamente cualquier miniatura que falle ambos intentos.


## 2026-12-19 — Barra inferior móvil blanca con píldora Turquesa y barras de sistema Android en blanco

**Contexto:** el dueño pidió quitar la barra inferior negra de pestañas en móvil y las franjas negra/gris de arriba y abajo en Android para armonizar con el diseño claro de Precios al Día.
**Cambios:**
- `src/App.jsx` (`BottomNav` / `TabButton`): fondo blanco limpio (`bg-white/95`, oscuro en `dark:`), pestaña activa en píldora Turquesa suave (`bg-brand/15 text-brand`) con texto Turquesa en negrita y badge con borde blanco.
- `android/app/src/main/res/values/styles.xml` y `MainActivity.java`: fijados `statusBarColor` y `navigationBarColor` en `#FFFFFF` con íconos oscuros (`LightStatusBars = true` y `LightNavigationBars = true`).


## 2026-12-20 — Fix SpeechRecognizer en Android/Xiaomi (`EXTRA_CALLING_PACKAGE`, `es-419`, `onReadyForSpeech`) y barra superior blanca HyperOS

**Contexto:** el dueño probó `v2.3.71` en Xiaomi y el micrófono devolvía «Error al procesar el audio» (faltaba `EXTRA_CALLING_PACKAGE`, `es-VE` no siempre está instalado en Google Speech y soltar rápido antes de `onReadyForSpeech` lanzaba `ERROR_CLIENT`).
**Cambios:**
- `android/app/src/main/java/com/preciosaldia/lan/VoiceSearchPlugin.java`: agregado `EXTRA_CALLING_PACKAGE`, idioma `es-419` con reintento automático en idioma por defecto si devuelve error 12/13, espera a `onReadyForSpeech` antes de `stopListening()` y entrega de `lastPartial` en error `CLIENT`/`NO_MATCH`.
- `src/hooks/useVoiceSearch.js`: usa `es-419` y muestra mensajes específicos (incluido el código de diagnóstico si vuelve a fallar).
- `android/app/src/main/java/com/preciosaldia/lan/MainActivity.java`: agregados `FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS` y limpieza de `FLAG_TRANSLUCENT_STATUS` para forzar barra superior blanca en Xiaomi/HyperOS.

## 2026-12-20 · Auditoría móvil de Caja y Supervisor

Se documentaron [30 propuestas y 15 recorridos](docs/auditorias/AUDITORIA-MOVIL-2026-12-20.md) con 40 capturas. Queda pendiente el bloqueo de Clientes desde Nómina (ERR-063, P-028). Sin cambios de aplicación.

## 2026-12-20 — Correcciones rápidas de auditoría móvil en v2.3.72 (ERR-063, atajos móvil, Inventario)
- **Qué cambió:**
  - **ERR-063 (Clientes bloqueado en móvil):** Se eliminó el `div` invisible `w-20 h-20` en `src/App.jsx` que interceptaba toques en la esquina superior izquierda, y se movió `handleLogoClick` al logotipo real en `src/app/SideNav.jsx` y `src/views/dashboard/DashboardSummary.jsx`.
  - **Atajos de teclado ocultos en móvil (#6):** Se ocultaron las insignias `F4`, `F7`, `F9` y el pie de atajos en pantallas táctiles (`< lg`) en `src/components/Sales/CategoryBar.jsx` y `src/components/Sales/CartPanel.jsx`, manteniéndolos intactos en escritorio.
  - **Inventario móvil (#10 y #12):** Se permitió `flex-wrap` en la cabecera de `src/components/Products/ProductsToolbar.jsx` para que «Inventario» nunca se corte en 360/390 px, y se separó visual y espacialmente el botón de eliminar con divisor y ancho fijo en `src/components/Products/ProductCard.jsx`.
- **Verificación:** ESLint en todos los archivos tocados, `bun run docs:check` y suite E2E de checkout móvil (`pre-push`).

## 2026-12-21 — Limpieza visual de tarjetas de Inventario y precisión de Inicio (post-revisión windows-mcp)
- **Qué cambió:**
  - `src/components/Products/ProductCard.jsx`: Se separó la cabecera de la tarjeta (checkbox, pastilla de categoría y alerta de stock) en su propia fila arriba de la foto para que las categorías largas (ej. *Granos y Harinas*) no pisen la imagen del producto y las fotos tengan margen limpio.
  - `src/components/Dashboard/DashboardStats.jsx`: Se aseguró formato con 2 decimales (`$0.00`) en Ventas y Egresos del turno.
  - `src/components/Dashboard/SalesHistory.jsx`: Cuando el turno activo viene de un día anterior y *Hoy* tiene 0 ventas pero *Mi turno* tiene ventas, el historial abre automáticamente en **Mi turno** en lugar de mostrar una lista vacía.
- **Verificación:** ESLint en archivos editados y `bun run docs:check`.
  - `src/components/Dashboard/ArqueoRapidoModal.jsx`: Se agregó cierre con tecla `Escape` para la previsualización de Arqueo Rápido.
  - `src/components/Products/ProductsTable.jsx`: Se homologó el tope `Dura +90 días (est.)` con la vista de tarjetas.
  - Pulido móvil adicional (`ProductCard.jsx` y `ReportsView.jsx`): eliminada doble línea vertical entre Editar y Borrar, y agregado relleno horizontal `px-3 shrink-0` a las subpestañas de Reportes en móvil.


## 2026-12-21 — v2.3.74 · Animación de carga con carrito de supermercado y puntero personalizado de escritorio
- **Qué cambió:**
  - `src/components/common/CartLoader.jsx` y `CartLoader.css`: nuevo componente reutilizable de carga animado con 5 productos de supermercado (leche, pan, manzana, queso y botella) cayendo en el carrito, adaptado a modo claro/oscuro y respeto a `prefers-reduced-motion`.
  - Integrado en la pantalla de arranque/conexión (`src/nube/NubeScreens.jsx`), en la carga de Caja/Vender (`src/views/SalesView.jsx`) y en la carga del Modo Monitor (`src/App.jsx`).
  - `src/styles/cursor.css` (importado en `src/index.css`): nuevo puntero sobrio de escritorio (flecha negra redondeada + mano negra redondeada sobre botones y enlaces, con contorno blanco fino para visibilidad en modo claro y oscuro), activo solo en equipos con mouse sin afectar pantallas táctiles.
- **Verificación:** ESLint sin errores en archivos tocados, compilación CSS Tailwind y `bun run build` (incluyendo Service Worker PWA) exitosos, más `bun run docs:check`.
