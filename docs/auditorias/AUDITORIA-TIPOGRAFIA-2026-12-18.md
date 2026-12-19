# Auditoría de Tipografía y Coherencia Visual — Precios al Día

- **Fecha:** 2026-12-18
- **Alcance:** Cabeceras de pestañas principales (*Reportes, Inventario, Clientes/Gestión, Mis Cuentas, Ajustes*), tarjetas y montos en *Reportes* y *Gastos*, *Monitor Kiosco*, y carga global de fuentes (`src/main.jsx`, `tailwind.config.js`, `src/styles/tokens.css`).
- **Estado:** ✅ Aplicadas las 5 mejoras aprobadas por el dueño.

---

## 1. Hallazgos originales

1. **Reportes era la única pestaña con título en *Instrument Serif*** (`.display` en `src/views/ReportsView.jsx`), mientras *Inventario*, *Clientes*, *Mis Cuentas* y *Ajustes* usaban *Work Sans* (`font-black`).
2. **Montos de gastos con letra editorial:** `ReportsExpensesTab.jsx` y `GastosInternosModal.jsx` aplicaban `font-display` (*Instrument Serif*) sobre montos de dinero y tarjetas de gastos.
3. **Montos grandes de Reportes sin alineación tabular:** `ReportsMetricsTab.jsx`, `ReportsExpensesTab.jsx` y `ReportsPurchasesTab.jsx` no aplicaban `tabular-nums`.
4. **Sobrecarga de fuentes al arranque:** `src/main.jsx` empaquetaba **6 familias** (20 archivos CSS): *Work Sans*, *Instrument Serif*, *Outfit*, *JetBrains Mono*, *DM Mono* y *Plus Jakarta Sans*.
5. **Tamaños dispares de cabecera:** *Inventario* (`15px–18px`), *Ajustes* (`18px`), *Clientes/Mis Cuentas* (`24px`) y *Reportes* (`24px–30px`).

---

## 2. Mejoras aplicadas (`#1` a `#5`)

| # | Mejora | Archivos actualizados | Estado |
|---|---|---|---|
| **1** | Unificar título de *Reportes* a *Work Sans* (`font-black`) | `src/views/ReportsView.jsx` | ✅ Aplicado |
| **2** | Quitar *Instrument Serif* (`font-display`) de montos y tarjetas de Gastos + agregar `tabular-nums` | `src/components/Reports/ReportsExpensesTab.jsx`, `src/components/GastosInternos/GastosInternosModal.jsx` | ✅ Aplicado |
| **3** | Agregar `tabular-nums` a KPIs y totales de Reportes | `src/components/Reports/ReportsMetricsTab.jsx`, `src/components/Reports/ReportsExpensesTab.jsx`, `src/components/Reports/ReportsPurchasesTab.jsx` | ✅ Aplicado |
| **4** | Estandarizar fuentes operativas a **2 familias** (*Work Sans* con peso `900` + *JetBrains Mono*), reservando *Instrument Serif* solo para Bienvenida/Términos/Recuperar clave; eliminar *Outfit*, *DM Mono* y *Plus Jakarta Sans* | `src/main.jsx`, `tailwind.config.js`, `src/styles/tokens.css`, `src/views/MonitorView.jsx`, `src/remotion/LogoMark.jsx` y 12 componentes que usaban `font-outfit` | ✅ Aplicado |
| **5** | Escala única de título de pestaña (`text-lg sm:text-2xl font-black tracking-tight`) | `src/views/ReportsView.jsx`, `src/components/Products/ProductsToolbar.jsx`, `src/views/CustomersView.jsx`, `src/views/WalletView.jsx`, `src/views/SettingsView.jsx` | ✅ Aplicado |

---

## 3. Regla tipográfica oficial del sistema

- **Interfaz, títulos, botones y montos:** `Work Sans` (`400` a `900`), con `tabular-nums` en montos y contadores.
- **Códigos, correlativos y tasas técnicas:** `JetBrains Mono` (`font-mono tabular-nums`).
- **Editorial (solo bienvenida, términos y recuperar contraseña):** `Instrument Serif` (`font-display`).
