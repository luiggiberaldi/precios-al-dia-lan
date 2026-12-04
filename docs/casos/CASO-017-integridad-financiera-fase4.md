# CASO-017 — Integridad financiera Fase 4 (Blindaje LAN, Gaveta Compartida y Cola Offline)

**Fecha:** 2026-12-03 · **Estado:** Verificado · **Errores relacionados:** `ERR-051`, `ERR-052`, `ERR-053`, `ERR-054`

## En resumen

- Se completó la **Fase 4 (cierre del Plan «Reloj Suizo»)**: el servidor local (PGlite/Postgres) ahora rechaza montos `NaN`, negativos o tasa `<= 0` en ventas, clientes y proveedores; el libro de proveedores es inmutable; los movimientos rezagados en **Gaveta Compartida (`shared`)** ya no contaminan el turno siguiente; `/lan/rpc/:fn` devuelve `401` ante tokens expirados; y las anulaciones offline de fiados que nunca subieron se limpian sin trabar la cola del cajero.

## Qué cambió

1. **Migración `supabase/nube/migrations/034_blindaje_lan_fase4.sql` (`ERR-051`, `ERR-052`):**
   - `process_checkout`: rechaza `qty = 'NaN'`, `total_usd`/`total_bs` negativos o `NaN` y `rate <= 0` o `NaN` con código `22023`.
   - `push_supplier_movements`: rechaza `amount_usd = 'NaN'` con `22023`, y agrega trigger `supplier_movements_no_change` (`BEFORE UPDATE OR DELETE`) para que el libro de proveedores sea inmutable igual que stock y clientes.
   - `push_records_v2` (caja compartida): cualquier movimiento rezagado con `cajaCerrada = false` cuyo `shiftId` ya figure `'closed'` en `shared_cash_shifts` se guarda automáticamente como `cajaCerrada = true, lateAfterClose = true`.
2. **Consistencia HTTP `401` en `desktop/server/lanServer.mjs` (`ERR-053`):** `/lan/rpc/:fn` responde `401` cuando llega un token expirado o revocado (alineado con `/lan/query`).
3. **Limpieza de pares cancelados en `src/nube/customerLedgerSync.js` (`ERR-054`):** si un fiado y su `ANULACION` están ambos pendientes en cola local sin haber subido nunca, se cancelan a `$0` neto sin dejar deuda fantasma ni trabar al cajero en `42501`.

## Verificación

- `tests/nube/sql/fase4BlindajeLan.test.js` (PGlite real con migraciones `001`–`034`): **4/4 en verde**.
- `tests/fase4OfflineQueueCancel.test.js`: **1/1 en verde**.
- `bunx eslint desktop/server/lanServer.mjs src/nube/customerLedgerSync.js`: **0 errores**.
- `bun run docs:check`: **0 errores**.
- No verificado con equipos reales en red WiFi en esta entrega.
