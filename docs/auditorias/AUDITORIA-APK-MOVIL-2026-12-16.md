# Auditoría UX y Operativa — Pestañas en versión Android APK (2026-12-16)

**Estado:** Aplicada completa (`#1` a `#7`) · **Versión:** `v2.3.53` (`versionCode 5`)

## En resumen
- **Calificación inicial:** `7.2 / 10` (flujo multi-moneda y cobro en 1 toque fuertes, pero bloqueado por superposición de la barra superior de Android 15/16 en todas las vistas).
- **Cobertura:** Capturas reales de *Inicio*, *Cobrar (Dólares y Bolívares)*, *Inventario* y *Barra inferior*; revisión en código de *Vender* y *Ajustes*.

## Hallazgos aplicados hoy (`#1` a `#7`)
1. **Urgente — Barra superior Android 15/16 Edge-to-Edge (`MainActivity.java`):** `ViewCompat.setOnApplyWindowInsetsListener` aplicando relleno exacto de `systemBars | displayCutout` + barra clara con íconos oscuros (`#FBFAF7`), eliminando todo choque con la hora, señal y batería en todas las pantallas y modales.
2. **Urgente — Separación del botón Cerrar Sesión (`DashboardSummary.jsx`):** separador vertical y mayor espacio entre Carrito/Wi-Fi y Salir en celular para evitar cierres accidentales de turno.
3. **Victoria rápida — Contraste de barra inferior (`App.jsx`):** íconos y textos inactivos elevados a `text-slate-200` / `text-slate-300` sobre fondo oscuro.
4. **Victoria rápida — Billetes rápidos en Cobrar › Dólares (`CheckoutPaymentBars.jsx`):** botones táctiles `+$5`, `+$10`, `+$20`, `+$50`, `+$100` (usando `sumR` de `dinero.js`) + botón *Limpiar*.
5. **Victoria rápida — Texto cortado y aire inferior (`SalesHistory.jsx`, `CheckoutModal.jsx`):** placeholder acortado a `"Buscar ticket, cliente o producto..."` y `pb-36` en *Cobrar* para no cortar `"Más opciones"`.
6. **Mejora de fondo — Escáner con cámara en Vender e Inventario (`SearchBar.jsx`, `SalesView.jsx`, `ProductsToolbar.jsx`):** botón directo `<ScanBarcode />` conectado a `BarcodeCameraModal`.
7. **Mejora de fondo — Tarjetas compactas sin foto en Inventario móvil (`ProductCard.jsx`):** colapsa el recuadro vacío en celular cuando no hay foto y compacta el pie de `Etiqueta` para mostrar 6–8 productos por pantalla.
