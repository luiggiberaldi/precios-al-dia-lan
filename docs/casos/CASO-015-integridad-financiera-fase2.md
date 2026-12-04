# CASO-015 — Integridad financiera Fase 2 (Precisión matemática y ganancia real)

**Fecha:** 2026-12-03 · **Estado:** Verificado · **Errores relacionados:** `ERR-041`, `ERR-042`, `ERR-043`, `ERR-044`, `ERR-045`

## En resumen

- Se blindó el motor matemático y el cálculo de ganancias para que **ningún redondeo produzca `NaN`**, los **descuentos con decimales y el `totalCop` con IVA sean exactos**, los **avances de efectivo no descuadren gaveta ni comisiones COP**, y la **ganancia en USD sea inmune al cambio de tasa a mitad del día**, reflejando el Doble Precio, el costo congelado y los gastos operativos/nómina.

## Qué cambió

1. **Sin `NaN` en montos diminutos (`src/utils/dinero.js`):** `_shiftRound` maneja el rango `[1e-12, 1e-6)` sin romper la notación científica (`ERR-041`).
2. **Descuentos decimales, `totalCop` con IVA y pagos mixtos POS (`src/core/FinancialEngine.js`, `src/utils/checkoutProcessor.js`, `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosPay.js`):** `12,5%` ya no se redondea a `13%`, `totalCop` reutiliza el cálculo único con IVA y ratios exactos, y el POS táctil usa `divR`/`mulR` (`ERR-042`).
3. **Avances de efectivo (`src/views/SalesView.jsx`, `src/core/FinancialEngine.js`):** bloquea `qty > 1` en avances desde el carrito y, defensivamente, multiplica efectivo/comisión por `qty` y convierte comisiones COP con `tasaCop` (`ERR-043`).
4. **Ganancia real e inmune a la tasa (`src/core/FinancialEngine.js`, `src/utils/closeDaySummary.js`, `src/services/supervisorFinancials.js`, `src/utils/reportsProcessor.js`, `src/utils/customerTransactionProcessor.js`):** nuevo `calculateAggregateProfitUsd` (cada venta a su propia tasa), congelamiento de `effectivePriceUsd` (Doble Precio) y `costFrozen`, créditos manuales con ganancia `0`, y exposición de `operatingExpensesUsd` y `netProfitUsd` descontando gastos/nómina (`ERR-044`).
5. **Ventas de `$0,01` y botón de cobrar seguro (`src/utils/checkoutProcessor.js`, `src/hooks/useCheckoutFlow.js`):** se permite cobrar exactamente `$0,01` y `handleCheckout` libera `isProcessingRef` en un bloque `finally` (`ERR-045`).

## Verificación

- `bunx vitest run tests/fase2PrecisionYGanancia.test.js tests/fase1IntegridadFinanciera.test.js tests/withLock.test.js tests/ivaTotals.test.js tests/changeSplit.test.js`: todos los casos en verde.
- `bun run lint`: 0 errores.
- `bun run docs:check`: 0 errores.
- No verificado con clics en pantalla real en esta entrega.
