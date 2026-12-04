# CASO-014 — Integridad financiera Fase 1 («Reloj Suizo»)

**Fecha:** 2026-12-03 · **Estado:** Verificado · **Errores relacionados:** `ERR-036`, `ERR-037`, `ERR-038`, `ERR-039`, `ERR-040`

## En resumen

- Tras auditar de punta a punta todos los flujos de dinero del sistema, se corrigieron los **5 fallos críticos** que podían regalar saldo al anular fiados en LAN, repetir un cobro fallido por el candado de escritura, descuadrar cierres en Pesos Colombianos (COP), inflar efectivo en el Modo Supervisor o recortar billetes USD en vueltos redondeados en Bs.
- **Impacto en el negocio:** cero saldo regalado en anulaciones multicaja, cero cobros duplicados por reintento del candado, cierres en COP exactos al peso, reportes del Supervisor alineados con la caja principal y vueltos sugeridos fieles a la gaveta real.

## Qué cambió

1. **Candado de escritura (`src/utils/withLock.js`):** distingue fallos del navegador antes de iniciar el trabajo vs. errores lanzados dentro del cobro/anulación, evitando re-ejecutar dos veces una operación fallida (`ERR-036`).
2. **Anulación de fiados en LAN/Nube (`src/utils/voidSaleProcessor.js` + `supabase/nube/migrations/033_integridad_financiera_fase1.sql`):** la caja usa el mismo ID determinista `void-rev:<id>` que el servidor y `push_customer_movements` verifica idempotencia por `(account_id, customer_id, reversal_of)` (`ERR-037`).
3. **Egresos, remesas y pagos en COP (`src/utils/supplierPayment.js`, `src/utils/casheaRemittanceProcessor.js`, `src/core/FinancialEngine.js`):** se persiste `tasaCop` y `amountCop`, y el motor lee `amountCop` / `amountInput` directamente en lugar de reconstruir desde `amountUsd = 0` (`ERR-038`).
4. **Desglose de pagos del Modo Supervisor (`src/services/supervisorFinancials.js`):** ignora ventas `ANULADA` y egresos fuera de caja, evita duplicar `VENTA_FIADA`/`VENTA_CASHEA` sin pagos en `efectivo_bs`, descuenta vueltos físicos (`changeUsd`/`changeBs`) e incluye gastos, pagos a proveedores y avances (`ERR-039`).
5. **Vuelto en Bs con redondeo `ceil` y gaveta USD en `$0` (`src/components/Sales/CheckoutModal.jsx`, `src/components/Sales/CheckoutModalPOS/parts/changeReparto.js`):** alinea `CheckoutModal.jsx` con `changeReparto.js` para no exceder el vuelto real en modo `ceil` ni recortar dólares a centavos imposibles, y trata `floatUsd = 0` como cero real en lugar de infinito (`ERR-040`).

## Verificación

- `bunx vitest run tests/withLock.test.js tests/fase1IntegridadFinanciera.test.js tests/nube/sql/f4Clientes.test.js`: todos los casos en verde.
- `bun run lint`: 0 errores.
- `bun run docs:check`: 0 errores y 0 enlaces rotos.
- No verificado en pantalla real con clics en esta entrega.
