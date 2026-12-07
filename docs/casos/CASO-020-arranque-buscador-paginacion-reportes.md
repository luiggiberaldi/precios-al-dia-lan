# CASO-020 — Arranque más liviano, buscador instantáneo y paginación en Reportes

**Fecha:** 2026-12-06  
**Estado:** Verificado  
**Módulos:** Arranque / PWA, Vender (Caja), Reportes, Respaldos locales

---

## En resumen

Se aplicaron las mejoras de fondo 7 y 8 de la auditoría de rendimiento a 1 año: carga diferida real de librerías pesadas (`html5-qrcode`, `jspdf`, `html2canvas`), buscador de productos con caché `WeakMap` y tokenización única, límite LRU en memoria para fotos, paginación «Ver más» en Cierres/Gastos/Compras, agrupación mensual automática para gráficos de rangos largos (>45 días), y desactivación del respaldo duplicado en IndexedDB cuando el servidor LAN ya respalda en disco.

---

## 1. Qué problema resolvemos (en lenguaje del negocio)

- **Arranque pesado en equipos modestos:** al abrir la app se precargaban librerías de cámara QR, generadores PDF y captura de pantalla aunque el usuario no las usara.
- **Búsqueda lenta con miles de productos:** cada letra escrita en Caja volvía a limpiar tildes de todos los productos y `CategoryBar` filtraba categorías sin memorizar en cada render.
- **Memoria y listas largas en Reportes:** tras meses de operación, las pestañas de Cierres, Gastos y Compras pintaban todos los registros sin paginación, el gráfico anual intentaba pintar 365+ barras, expandir una venta recalculaba filtros sin `useMemo`, la caché RAM de fotos no tenía tope y `useAutoBackup` duplicaba toda la base en IndexedDB cada 30 min en modo LAN.

---

## 2. Qué se cambió

- **Carga bajo demanda (`lazy`):**
  - `src/App.jsx`: `PairingScanScreen` movido a `lazyWithRetry` + `Suspense` (saca `html5-qrcode` del bundle inicial).
  - `src/views/MonitorView.jsx`: eliminado import muerto de `html2canvas` (saca ~201 KB de precarga).
  - `src/utils/dailyCloseGenerator.js`, `kardexReportGenerator.js`, `purchasesReportGenerator.js`, `supervisorReportGenerator.js`, `supplierReportGenerator.js`, `ticketGenerator.js`: `jsPDF` cargado vía `await import('jspdf')` solo al exportar PDF (saca ~387 KB de precarga inicial).
- **Buscador y memoria:**
  - `src/utils/searchMatch.js`: caché `WeakMap` por referencia de producto y tokenización única de consulta (`tokenizeSearchQuery`).
  - `src/components/Sales/CategoryBar.jsx`: `activeCategories` y `showCategoryChips` memorizados en `O(P + C)`.
  - `src/services/imageBlobCache.js`: tope LRU de `400` entradas en `memoryCache`.
- **Reportes y respaldo local LAN:**
  - `src/components/Reports/ReportsMetricsTab.jsx`: filtros de historial memorizados con `useMemo` y agrupación automática por mes cuando el gráfico supera 45 días.
  - `src/components/Reports/ReportsHistoryTab.jsx`, `ReportsExpensesTab.jsx`, `ReportsPurchasesTab.jsx`: paginación incremental «Ver más» de 30 en 30.
  - `src/hooks/useAutoBackup.js` y `src/App.jsx`: parámetro `enabled` desactivado en modo LAN/Nube para evitar duplicar todo IndexedDB cada 30 min mientras el servidor LAN ya guarda `.json.gz` en disco.

---

## 3. Verificación

- `eslint --quiet` en los 16 archivos modificados: `0` errores.
- Pruebas dirigidas de Vitest (`searchMatch`, `merchandisePurchases`, `reportsPurchasesTab`, `dailyClose`, `kardexReportGenerator`, `autoBackup`): verificadas.
- `bun run build` y `bun run docs:check`: verificados con reducción real del precache inicial en `dist/index.html`.
