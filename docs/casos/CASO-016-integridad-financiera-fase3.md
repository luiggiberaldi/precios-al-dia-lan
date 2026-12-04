# CASO-016 — Integridad financiera Fase 3 (Cartera, Proveedores, Aportes y Reportes)

**Fecha:** 2026-12-03 · **Estado:** Verificado · **Errores relacionados:** `ERR-046`, `ERR-047`, `ERR-048`, `ERR-049`, `ERR-050`

## En resumen

- Se blindó la reconstrucción de cartera de clientes para que sume movimiento por movimiento (inmune a desfasajes multicaja offline), se cerraron huecos en facturas de proveedor «ya pagadas desde caja», aportes antes de abrir turno y filtros de reportes/Supervisor.

## Qué cambió

1. **Reconstrucción exacta de cartera y tope de saldo a favor (`src/utils/customerLedger.js`, `src/services/customerWalletService.js`):** `calculateLedgerBalance`, `rebuildCustomersFromLedger` y `rebuildCustomerSnapshot` ahora suman todos los movimientos no anulados (`CREDIT` − `DEBIT`) en vez de leer solo el último `balanceAfterUsd`, y `CREDIT_USED` valida `round2(amount) <= round2(available)` sin dejar deuda de `$0,01` (`ERR-046`).
2. **Facturas de proveedor «ya pagadas desde caja» (`src/hooks/useSupplierManagement.js`):** la escritura en `bodega_sales_v1` pasa bajo `withLock('pos_write_lock')`, usa hora ISO actual y estampa `shiftId` del turno abierto para descontar siempre del arqueo del día (`ERR-047`).
3. **Aporte de caja solo con turno abierto (`src/views/DashboardView.jsx`):** `handleSaveAporteFromDashboard` exige caja abierta para evitar aportes que desaparecen al abrir turno minutos después (`ERR-048`).
4. **Filtros limpios en historial de cierres, inicio y top productos (`src/utils/reportsProcessor.js`, `src/hooks/useDashboardMetrics.js`):** `groupSalesByCierreId` excluye ventas `ANULADA` y egresos con `afectaCaja === false`; `todayGastos` excluye autoconsumo/mercancía de nómina; `topProducts` incluye solo ventas reales (`ERR-049`).
5. **Unidades de inventario consistentes en Supervisor (`src/services/supervisorMetrics.js`):** `totalQty` ignora stocks negativos, igualando a `computeInventoryValuation` del Inicio (`ERR-050`).

## Verificación

- `bunx vitest run tests/fase3CarteraProveedoresTurnos.test.js tests/fase2PrecisionYGanancia.test.js tests/fase1IntegridadFinanciera.test.js tests/withLock.test.js`: todos los casos en verde.
- `bunx eslint` sobre los archivos modificados: 0 errores.
- `bun run docs:check`: 0 errores.
- No verificado con clics en pantalla real en esta entrega.
