# Empieza aquí: cómo funciona Bodega (Precios al Día LAN)

> Revisado 2026-12-03 (`v2.2.3`). Para la **foto ejecutiva de cómo funciona hoy** en 2 páginas, ver [ESTADO-ACTUAL.md](../ESTADO-ACTUAL.md). Si algo no coincide con el código, regístralo en [ERRORES.md](../ERRORES.md) y corrígelo.

## En una frase

Es la **caja registradora y red local (LAN) de una bodega venezolana**. Vende, descuenta inventario (incluso con 1, 2 o 3 presentaciones), lleva deudas y nómina, permite cajas con gaveta separada o compartida, y deja que el dueño supervise todo desde su celular. Funciona **sin internet** (en el equipo y por WiFi local) y se sincroniza a la nube cuando hay conexión.

## Quiénes la usan

| Persona | Qué puede hacer | De dónde sale |
|---|---|---|
| **Administrador** (`ADMIN`) | Todo | `src/hooks/store/useAuthStore.js` |
| **Cajero** (`CAJERO`) | Vender, ver inventario y clientes. No abre Reportes ni Ajustes (ni con Ctrl+K) | `src/app/roleTabs.js` |
| **Supervisor** (el dueño, de forma remota) | Ve ventas, inventario y caja desde su celular o PC y manda órdenes a la caja | [Supervisor](modulos/SUPERVISOR.md) |

## Las pantallas

En Android, «Abrir instalador» abre la confirmación del sistema. Si cancelas, puedes reintentar o tocar «Más tarde» para seguir cobrando.

| Pantalla (id interno) | Para qué sirve | Documento |
|---|---|---|
| **Inicio** (`inicio`) | Resumen del día, apertura y cierre de caja, efectivo esperado | [Cierre de caja](modulos/CIERRE-DE-CAJA.md) |
| **Vender** (`ventas`) | Cesta, cobro, vuelto, recibo | [Venta](modulos/VENTA.md) |
| **Inventario** (`catalogo`) | Productos, precios, presentaciones multinivel (1–3 niveles), fotos LAN y stock | [Inventario](modulos/INVENTARIO.md) · [CASO-007](../casos/CASO-007-presentaciones-multinivel-productos.md) · [CASO-009](../casos/CASO-009-buscador-fotos-tres-capas-lan.md) |
| **Gestión** (`clientes`) | Clientes (fiado, abonos, saldo a favor), proveedores y **Nómina** (solo Administrador: adelantos, pagos, bonos, descuentos y mercancía que se lleva el empleado) | [CASO-005](../casos/CASO-005-nomina-simple.md) |
| **Reportes** (`reportes`) | Ventas y ganancia por período. Solo Administrador | — |
| **Ajustes** (`ajustes`) | Negocio (incluye Nómina, modo Caja compartida, paquetes de rol y carnets), usuarios, sistema, licencia, supervisor. Solo Administrador | [CASO-008](../casos/CASO-008-modo-caja-compartida.md) · [CASO-012](../casos/CASO-012-paquetes-de-rol.md) |

Además existen la vista del dueño (**Supervisor / Monitor**) y la calculadora.

## Los principios que explican casi todo

1. **El dinero va en dólares.** Se guarda en USD y los bolívares se calculan con la tasa del momento. Ver [Reglas del dinero](modulos/REGLAS-DEL-DINERO.md).
2. **Primero se guarda en el equipo.** La venta queda en el equipo y luego sube a la nube. Por eso la caja no se detiene si cae internet.
3. **Todo movimiento deja rastro.** Ventas, cobros, gastos, aperturas y cierres son registros que no se borran: se anulan.
4. **Una venta es todo o nada.** Si algo falla a la mitad, no queda a medias.

## Dónde guarda las cosas

| Qué | Dónde |
|---|---|
| Ventas, productos, clientes | Almacén local del navegador (IndexedDB) vía `src/utils/storageService.js`; claves `bodega_sales_v1`, `bodega_products_v1`, `bodega_customers_v1` |
| Copia en la nube | Supabase (`sync_documents`, respaldos) |
| Licencias | Estación Maestra (otro proyecto Supabase) |

## Mapa de carpetas

| Carpeta | Qué hay |
|---|---|
| `src/core/` | Motor financiero y almacén de estado |
| `src/utils/` | Procesos de negocio: cobrar, anular, cerrar caja, dinero, granel |
| `src/services/` | Servicios (auditoría, tasas, supervisor) |
| `src/hooks/` | Lógica de pantallas (cobro, inicio, sincronización) |
| `src/views/` y `src/components/` | Pantallas y piezas visuales |
| `supabase/migrations/` | Cambios de base de datos |
| `docs/` | Esta documentación, planes, informes y auditorías |

Para ver **cada flujo dibujado paso a paso** (arranque, vincular cajas, PIN, venta, caja, sincronización, Supervisor, respaldos, licencia), ver [Diagramas de flujo del sistema](FLUJOS-DEL-SISTEMA.md).

Para el detalle técnico completo, ver [AGENT.md](../../AGENT.md). Palabras difíciles: [Glosario](GLOSARIO.md).

## Equipos y empleados

Entra con el PIN del dueño y selecciona **Resumen** para comprobar las cajas. Si aparece un total parcial o sin verificar, revisa la conexión y pulsa **Actualizar** o **Reintentar**. En **Equipos** encontrarás la licencia, la conexión de cajas y las acciones de cada dispositivo. En **Empleados** puedes crear, editar, cambiar el PIN o desactivar desde **Más opciones**. Consulta el [detalle del cambio](../casos/CASO-024-equipos-empleados.md).
