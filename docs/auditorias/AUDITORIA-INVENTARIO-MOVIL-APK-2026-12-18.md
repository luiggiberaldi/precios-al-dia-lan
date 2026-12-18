# Auditoría visual UX — Inventario en versión móvil APK (2026-12-18)

**Estado:** Aplicadas mejoras `#1` a `#7` · Queda opcional `#8` (evaluar barra inferior de 6 → 5 destinos).  
**Archivos modificados:** `src/views/ProductsView.jsx`, `src/components/Products/ProductsToolbar.jsx`, `src/components/Products/ProductCard.jsx`.

## En resumen
- **Calificación inicial:** `5.8 / 10` (baja puntual respecto al `7.2 / 10` de la auditoría APK del 16-dic al revisar una captura real de 360px con catálogo de 2.438 productos).
- **Cobertura:** Captura real + código de *Cabecera*, *Alertas*, *Buscador/Filtros*, *Categorías* y *Tarjetas de producto*; *Tabla* y *Modales* solo en código.

## Hallazgos aplicados hoy (`#1` a `#7`)
1. **Urgente — Botón `Eliminar` recortado fuera de la tarjeta (`ProductCard.jsx`):** en `grid-cols-2` (`~162px`), los 4 botones del pie no cabían y la papelera roja quedaba cortada en un borde de 2–3px. Resuelto con vista **Lista compacta de 1 columna** por defecto en móvil (donde los 4 botones `Etiqueta`, `Movim.`, `Editar` y `Borrar` caben holgados con `min-h-[42px]`) y modo ícono limpio (`hidden sm:inline`) sin recorte en tarjetas de 2 columnas móvil.
2. **Victoria rápida — Redacción clara de alertas (`ProductsToolbar.jsx`):** reemplazado `"Alertas del inventario (5) · 9 urgentes"` por `"9 urgentes · ver (5)"` / `"Alertas (N tipos)"`.
3. **Victoria rápida — Tamaño táctil y alineación del pie (`ProductCard.jsx`):** todos los botones de acción ahora tienen `min-h-[42px]` / `44px` consistentes y alineación uniforme.
4. **Victoria rápida — Sin huecos blancos gigantes en filas (`ProductsView.jsx`):** aplicado `items-start sm:items-stretch` y vista de 1 columna por defecto en celular.
5. **Mejora de fondo — Lista compacta de 1 columna + selector `Lista | Tarjetas` en móvil (`ProductsView.jsx`, `ProductsToolbar.jsx`, `ProductCard.jsx`):** ahora celular arranca en `list` (persistido en `inventory_mobile_layout`), ocultando el recuadro de foto y poniendo checkbox + nombre + badge en 1 línea, con selector `Lista | Tarjetas` visible en `< 640px`.
6. **Mejora de fondo — Cabecera móvil compactada (`ProductsToolbar.jsx`):** pasa de 7 filas apiladas a 4 filas compactas agrupando `Inventario + conteo + acciones` en la fila 1 y `Valoración + Alertas` en la misma fila compacta.
7. **Mejora de fondo — Un solo scroll en móvil (`ProductsView.jsx`):** contenedor raíz cambiado a `overflow-hidden` en todos los tamaños para evitar doble scroll vertical en Android.

## Opcional pendiente
8. **Barra inferior de 6 destinos (`App.jsx`):** Material Design 3 recomienda máximo 5 botones. Queda como mejora opcional futura si el dueño desea mover `Ajustes` o agrupar `Reportes`.
