# CASO-019 — Rendimiento sostenido a 1 año (5 victorias rápidas)

**Fecha:** 2026-12-06  
**Estado:** Verificado  
**Módulos:** Caja / Ventas, Servidor LAN (PGlite), Respaldos, Supervisor Web

---

## En resumen

Se aplicaron 5 victorias rápidas para que la rapidez del sistema se mantenga constante tras 1+ año de datos: numeración de ventas en tiempo fijo (`O(1)`), eliminación de copia sombra y listener duplicado en cada cobro, respaldos LAN comprimidos (`.json.gz`) y restaurables hasta 200 MB, consulta condicional del Supervisor Web para ahorrar >95% de datos, e índices + mantenimiento semanal automático (`VACUUM ANALYZE`) en la base de datos interna.

---

## 1. Qué problema resolvemos (en lenguaje del negocio)

Tras una auditoría de rapidez proyectada a 1 año de operación continua (50.000+ ventas, 100.000+ movimientos de inventario y cartera, 3.000+ productos), se detectaron 5 cuellos de botella que degradaban la velocidad del sistema con el tiempo:

1. **Numeración de recibos cada vez más lenta:** en cada cobro, la Caja Principal escaneaba todas las ventas del año para calcular el siguiente correlativo (`#A-00035`).
2. **Doble escritura y doble refresco del catálogo al cobrar:** cada venta guardaba una copia de sombra completa de todo el catálogo en el navegador y disparaba dos listeners idénticos de actualización.
3. **Respaldos LAN gigantes e irrestaurables:** las copias automáticas en disco se guardaban en texto plano con sangría (100–250 MB al año), mientras el endpoint de restauración rechazaba archivos mayores a 10 MB.
4. **Consumo excesivo de datos en el Supervisor Web:** el celular descargaba el snapshot entero (1,5–3 MB) cada 6 segundos aunque no hubiera cambios, y la Caja Principal re-subía todo cada 60 segundos.
5. **Consultas diarias sin rango indexado y sin mantenimiento en PGlite:** `cash_day_summary` escaneaba todo el historial en cada venta y faltaban índices clave y limpieza periódica (`VACUUM ANALYZE`).

---

## 2. Qué se cambió

- **Migración `supabase/nube/migrations/035_rendimiento_anual_lan.sql`:**
  - Nueva tabla `public.caja_letter_counters` (sembrada desde `sales` y `device_counters`) para que `process_checkout` calcule el correlativo en tiempo constante `O(1)` sin escanear `public.sales`.
  - Nuevos índices en `customer_movements (account_id, server_at, id)`, `sales` (anulaciones por caja, fecha por cuenta y fecha por caja), `account_records(cash)` por `tipo` y `stock_discrepancies` abiertas.
  - `public.cash_day_summary` acotado por rango de fechas sargable (`start_ts` / `end_ts`) y consultas laterales `LIMIT 1` para última actividad.
- **`desktop/server/lanDb.mjs`:**
  - Exporta y restaura `caja_letter_counters` (reconstruyéndola automáticamente si se restaura un respaldo antiguo sin esa tabla).
  - Nueva rutina `runMaintenance()` que purga sesiones y códigos vencidos y corre `VACUUM ANALYZE` cada 7 días (programada 5 min tras arrancar para no interferir con la apertura de caja).
- **`src/utils/storageService.js`, `src/utils/checkoutProcessor.js` y `src/context/ProductContext.jsx`:**
  - Opción `skipShadowBackup: true` en el descuento de stock por venta (mantiene intacto el Circuit Breaker y la copia de sombra al editar/borrar productos).
  - Unificación de los dos listeners duplicados de `app_storage_update` / `storage` en `ProductContext`.
- **`desktop/server/lanServer.mjs`:**
  - Respaldos automáticos en disco ahora comprimidos en `.json.gz` (JSON compacto + `gzip` asíncrono), rotando tanto `.json` viejos como `.json.gz` nuevos.
  - `POST /lan/backup/restore` acepta tanto `.json` como `.json.gz` hasta `200 MB` (`MAX_BACKUP_RESTORE_BYTES`), manteniendo el tope de `10 MB` en las demás rutas.
- **`desktop/server/cloudBridge.mjs`, `supabase/lan/003_puente_supervisor_etag.sql`, `src/lan/cloudSupervisorClient.js` y `src/nube/NubeOwnerDashboard.jsx`:**
  - `cloudBridge`: heartbeat subido de 60 s a 15 min y deduplicación por hash SHA-1 para no re-subir snapshots idénticos.
  - Nueva RPC `lan_supervisor_get_snapshot_if_changed(p_session, p_since)` (con fallback automático a `lan_supervisor_get_snapshot` si aún no se aplica en Supabase) y refresco silencioso en `NubeOwnerDashboard` ajustado a 12 s.

---

## 3. Verificación y notas de despliegue

- **Pruebas:** `tests/lan/lanAnnualPerformanceQuickWins.test.js`, `tests/lan/lanCashDaySummary.test.js`, `tests/lan/lanSupervisorPerformance.test.jsx` (`createCloudSupervisorClient`), `bun run lint` (`0` errores), `bun run build` (`0` errores) y `bun run docs:check` (`0` errores).
- **Supabase remoto:** `supabase/lan/003_puente_supervisor_etag.sql` aplicado y verificado en producción (`xzxwegllxzvikltwbzrf`, función `lan_supervisor_get_snapshot_if_changed(p_session uuid, p_since timestamp with time zone)` activa).
