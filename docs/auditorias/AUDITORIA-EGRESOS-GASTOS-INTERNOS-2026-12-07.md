# Auditoría UX y de Flujo — Egresos y Gastos Internos

**Fecha:** 2026-12-07 · **Versión auditada:** `v2.3.4` · **Estado:** Victorias rápidas (1–5) aplicadas en `v2.3.5`; mejoras de fondo (6–8) pendientes a decisión del dueño.

## 1. En resumen + Mapa de cobertura

- **Calificación orientativa inicial:** `7.4 / 10`.
- **Mayor fortaleza:** escritura protegida bajo candado (`pos_write_lock`), soporte multi-moneda (`USD` / `Bs` / `COP`), modo *Retiro de Mercancía (Autoconsumo)* con devolución automática de inventario al anular, y protección de pagos de nómina.
- **Mayor oportunidad:** formulario demasiado alto que cortaba el botón principal abajo, falta de aviso temprano cuando la caja está cerrada, mezcla de salidas de dinero con retiros de mercancía en el total del historial, y un error silencioso al enviar gastos en pesos (`COP`).

### Mapa de cobertura del flujo (punta a punta)

| Pantalla / Punto de contacto | Revisión |
|---|---|
| Ventana *Egresos y Gastos Internos* — *Registrar Gasto* (`GastosInternosModal.jsx`) | Captura real + código |
| Modo *Retiro de Mercancía (Autoconsumo)* (`GastosInternosModal.jsx`) | Solo en código |
| Pestaña *Historial de Hoy* + Confirmación de anulación (`GastosInternosModal.jsx`) | Solo en código |
| Accesos desde *Inicio* (`DashboardView.jsx`, `DashboardCashControls.jsx`) | Solo en código |
| Reglas de guardado, candado y caja cerrada (`gastosInternosService.js`, `gastoInterno.js`) | Solo en código |
| Impacto en *Reportes › Gastos* (`ReportsExpensesTab.jsx`) y *Cierre de Caja* | Solo en código |
| Pantalla *Vender (Caja)* (`SalesView.jsx`) | Solo en código (sin acceso directo) |

## 2. Victorias rápidas (1–5) — APLICADAS

1. **Botón principal siempre visible y formulario compacto:** categorías compactas, nota opcional colapsable, pie fijo (`sticky bottom-0`), desplegable abriendo hacia arriba (`openUp`) y texto dinámico según método (*«Registrar salida de gaveta»* vs *«Registrar gasto (método)»*).
2. **Corrección de COP, `dinero.js` y bloqueo contra doble toque:** equivalencias y envío migrados a `round2`/`mulR`/`divR`, envío del monto físico exacto en pesos para `COP` y estado `Guardando...`.
3. **Aviso temprano de caja cerrada y guía de campos faltantes:** banner visible arriba del formulario si la caja está cerrada y el método saca efectivo; mensaje claro sobre el botón cuando falta un dato.
4. **Historial de Hoy separado y trazable:** dos tarjetas (*Salidas de dinero hoy* vs *Retiros de mercancía*), hora, responsable (`actor`), categoría propia de *Nómina* y aviso *«Se anula en Gestión › Nómina»*.
5. **Colados de marca, contraste, botones táctiles y español de mostrador:** `CustomSelect.jsx` unificado al turquesa oficial (`brand`) y `rounded-2xl`, limpieza de clases rotas, botones táctiles ampliados y vocabulario venezolano de mostrador (*Disponible*, *mercancía*, *cuadre de caja*).

## 3. Mejoras de fondo (6–8) — PENDIENTES / OPCIONALES

6. **Monto primero + atajos de gastos frecuentes de 1 toque** (*Bolsas, Hielo, Almuerzo, Flete, Limpieza, Agua*) y quitar *Otros* como categoría por defecto.
7. **Autoconsumo más inteligente:** respetar edición manual de la descripción al agregar productos, avisar visualmente si se pide más que lo disponible y agregar categoría `autoconsumo` en `ReportsExpensesTab.jsx`.
8. **Acceso rápido opcional desde *Vender (Caja)*** para usuarios con permiso de gastos sin perder la cesta en curso.

## 4. Qué NO copiar del mercado

- Exigir foto obligatoria de factura en gastos menores de bodega.
- Pedir PIN de gerente en cada gasto pequeño de caja chica.
