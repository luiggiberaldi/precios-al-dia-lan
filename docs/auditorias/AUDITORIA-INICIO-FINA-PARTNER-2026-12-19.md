# Comparativa de Inicio — Precios al Día vs. Fina Partner (2026-12-19)

**Estado:** Aplicado **Pack completo (`#1` a `#4`)** para la próxima versión (`v2.3.68`).  
**Archivos modificados:** `src/hooks/useDashboardMetrics.js`, `src/components/Dashboard/DashboardStats.jsx`, `src/components/Dashboard/DashboardTopTodayCard.jsx`, `src/components/Dashboard/DashboardActionAlerts.jsx`, `src/components/Dashboard/DashboardCashControls.jsx`, `src/views/DashboardView.jsx`, `tests/dashboardFinaImprovements.test.jsx`.

## Qué conservamos de Precios al Día
- Operación multi-moneda real (`$` + `Bs` + tasa BCV), desglose por método de pago, vista **Por caja** LAN, separación de rol Cajero vs. Dueño y apertura/cierre guiado (sin copiar el switch suelto de caja ni mezclar cifras del mes con las del día).

## Mejoras adoptadas (`#1` a `#4`)
1. **KPIs con variación `% + monto real vs. ayer`:** `useDashboardMetrics.js` calcula `yesterdayComparison` y `DashboardStats.jsx` muestra el indicador contextual en Ventas, Ganancia, Egresos (con color invertido) y Actividad.
2. **Tarjeta «Más vendidos hoy» (Top 3):** nuevo `DashboardTopTodayCard.jsx` en la columna derecha del Inicio con lista numerada limpia (`1`, `2`, `3`), unidades, monto, acceso `Ver todo >` y estado vacío tranquilo.
3. **Listas cortas visibles de cobros y pagos urgentes:** `DashboardActionAlerts.jsx` muestra directamente el top 3 de clientes por cobrar y el top 3 de facturas de proveedores vencidas/por vencer (con botón `+N más`), conservando el estado `Todo en orden`.
4. **Botón compacto «Reporte semanal» en 1 toque:** `DashboardCashControls.jsx` y `DashboardView.jsx` permiten al dueño descargar el PDF de los últimos 7 días en un solo clic (con candado contra doble toque).
