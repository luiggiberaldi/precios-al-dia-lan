# Auditoría UX y Funcional — Atajos de Teclado en Caja (2026-12-19)

**Estado:** Aplicadas las 5 correcciones (`#1` a `#5`, 100% completadas).  
**Archivos modificados:** `src/hooks/useSalesKeyboard.js`, `src/views/SalesView.jsx`, `src/components/Sales/KeyboardHelpModal.jsx`, `src/components/Sales/CheckoutModalPOS/index.jsx`, `tests/salesKeyboard.test.jsx`.

## En resumen
- **Calificación inicial (solo atajos de Caja):** `7.0 / 10` *(provisional sobre captura aportada y código; mapa bien repartido y permisos respetados, pero con choques con `Ctrl`/`Alt` y 5 modales abiertos que no bloqueaban atajos)*.
- **Cobertura:** Captura aportada + revisión de `useSalesKeyboard.js`, `SalesView.jsx`, `KeyboardHelpModal.jsx` y `CheckoutModalPOS/index.jsx`. No se ejecutaron pruebas en teclado físico ni pantalla táctil real.

## Correcciones aplicadas (`#1` a `#5`)
1. **Alto — Ignorar `Ctrl`/`Alt`/`Meta` y repetición (`e.repeat`):** `useSalesKeyboard.js` ignora ahora combinaciones con `Ctrl`, `Alt` o `Meta` (evitando que hacer zoom con `Ctrl +`/`Ctrl -` cambie cantidades en cesta o que `Alt + F4` abra «Vaciar cesta») y bloquea repeticiones accidentales en `F3`–`F10`, `?` y `Supr`.
2. **Alto — Bloquear atajos con los 5 modales faltantes:** `SalesView.jsx` pasa `hasBlockingModal` cubriendo PIN/Carnet de supervisor (`pendingActionAuth`), Registrar gasto (`isAddGastoOpen`), Aporte a caja (`isAporteOpen`), Alerta de cesta en espera (`holdAlertData`) y Escáner de cámara (`showCameraScanner`).
3. **Medio — `Backspace` ya no elimina productos por accidente:** `useSalesKeyboard.js` deja solo `Delete` (`Supr`) para quitar el ítem seleccionado de la cesta.
4. **Medio — Consistencia y tamaño táctil en `KeyboardHelpModal.jsx`:** `?` ahora abre y cierra la ayuda, `F10` aclara *"Reimprimir · En cobro: cobra e imprime"*, y los botones `X` y `Entendido` subieron a `min-h-[44px]`.
5. **Bajo — `Enter` en botones y oyente estable en Cobro:** `useSalesKeyboard.js` deja de interceptar `Enter` cuando el foco está en un botón/control interactivo; `CheckoutModalPOS/index.jsx` registra el oyente de `F9`/`F10` una sola vez usando `useRef` e ignora `e.repeat` y `Ctrl`/`Alt`/`Meta`.
