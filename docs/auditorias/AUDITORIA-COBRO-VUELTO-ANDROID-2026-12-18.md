# Auditoría UX y Operativa — Zona de Cobro y Vuelto en Android (2026-12-18)

**Estado:** Aplicadas correcciones y mejoras **`#1` a `#8`** (100% completadas).  
**Archivos modificados:** `src/components/Sales/CheckoutModal.jsx`, `src/components/Sales/CheckoutPaymentBars.jsx`, `src/components/Sales/MobileCheckout/MobileChangeAllocation.jsx`, `src/components/Sales/MobileCheckout/PaymentStatusSummary.jsx`, `tests/e2e/checkout-movil.e2e.spec.js`.

## En resumen
- **Calificación inicial:** `7.4 / 10` (motor `dinero.js`, vuelto realista y aviso de fondo de gaveta muy sólidos, pero con 1 bug real de botón mal cableado en `ChangeConfirmationModal` y fricción de 4 toques en ventas simples con vuelto).
- **Cobertura:** Revisión completa en código + cobertura E2E móvil (`tests/e2e/checkout-movil.e2e.spec.js`, 13 casos).

## Correcciones y mejoras aplicadas (`#1` a `#8`)
1. **Urgente (`ERR-060`) — Botón «Entregar realista» mal cableado (`CheckoutModal.jsx`):** se cambió `onDeliverAllUsd={deliverAllUsdChange}` por `deliverRealisticChange` para que entregue `$ enteros + resto en Bs` en lugar de dólares con centavos imposibles.
2. **Urgente — Candado `useRef` contra doble toque (`CheckoutModal.jsx`):** `submittingRef` bloquea toques repetidos en `CONFIRMAR VENTA` y en `ChangeConfirmationModal`.
3. **Urgente — Botón `Todo` de «Cambio en $» solo billetes enteros (`MobileChangeAllocation.jsx`):** redondea hacia abajo al billete configurado (`smallestUsdBill`) para no meter centavos de dólar en caja.
4. **Victoria rápida — Confirmación inteligente de vuelto en móvil (`CheckoutModal.jsx`):** cuando el vuelto es `< $20`, asignado directo con *Entregar así* sin ajuste manual/propina/billetera y la gaveta alcanza, confirma directo sin el 2do modal redundante.
5. **Victoria rápida — Badge de monto en pestañas de moneda (`CheckoutPaymentBars.jsx`):** `Dólares`, `Bolívares` y `COP` muestran el monto cargado aunque la pestaña no esté activa.
6. **Victoria rápida — Billete `+$1` + botón limpiar `✕` (`CheckoutPaymentBars.jsx`):** agregado `+$1` en grid 3×2 táctil y botón `✕` en cada barra de pago.
7. **Victoria rápida — Objetivos táctiles `44px` (`MobileChangeAllocation.jsx`):** steppers `−`/`+` elevados de `36px` a `44px` (`h-11 w-11`) y `Todo` de `32px` a `36px`.
8. **Mejora de fondo — Cabecera `Total / Pagado / Vuelto` en 3 columnas (`PaymentStatusSummary.jsx`):** evita choques visuales en `360px` con montos de 5+ cifras en `Bs`.
