# Registro de casos de cambio

Un caso es un trabajo grande (varios archivos, visible para el usuario, o que toca dinero, inventario o licencias). Reglas: [LEY-DOCUMENTACION.md](../LEY-DOCUMENTACION.md). Errores: [ERRORES.md](../ERRORES.md). Historia: [bitácora](../../bitacora.md).

## Convención

- **ID:** `CASO-NNN` correlativo de 3 dígitos. Nunca se reutiliza.
- **Archivo:** `CASO-NNN-slug-corto.md`.
- **Estados:** `Propuesto` · `En curso` · `Aplicado` · `Verificado` · `Revertido` · `Descartado`.
- **Fecha:** de registro (AAAA-MM-DD). Si es anterior, "(reconstruido)".
- Un caso = un objetivo. Si un cambio posterior modifica uno anterior, se crea un caso nuevo y se enlaza.
- La fila nueva va al final de la tabla.

## Casos

| ID | Título | Fecha | Estado | Resumen |
|---|---|---|---|---|
| [CASO-001](CASO-001-documentacion-estilo-farmacia.md) | Documentación estilo Farmacia | 2026-11-13 | Aplicado | Ley, errores, casos, pendientes, guardia suave y manual corto. |
| [CASO-002](CASO-002-caja-apertura-y-fondo.md) | Caja: apertura duplicada y fondo real de la gaveta | 2026-11-13 | Aplicado | No abrir dos cajas, fondo real en el cobro y aviso legible de vuelto en Bs. |
| [CASO-003](CASO-003-vender-estilo-farmacia.md) | Vender estilo Farmacia | 2026-11-14 | Aplicado | Fichas uniformes, buscador de 2 modos, cesta compacta, «Vaciar» en la cesta, más vendidos y hora de la tasa. |
| [CASO-004](CASO-004-cobro-pos-estilo-farmacia.md) | Cobro «Procesar Pago» estilo Farmacia y vueltos | 2026-11-14 | Aplicado | Resumen único, COBRAR junto al total, vuelto en opciones de un toque con «Sugerido», F9/Enter, Biopago, referencia de pago, teclado táctil. ERR-009 a 012. |
| [CASO-005](CASO-005-nomina-simple.md) | «Nómina simple» en Gestión | 2026-11-14 | Aplicado | «Clientes» pasa a «Gestión» con sub-pestaña Nómina (solo Administrador): adelantos, pagos, bonos y descuentos que cuadran en el cierre. Gastos internos con candado. Sin los errores E1–E3 de Donde Juancho. |
| [CASO-006](CASO-006-egress-realtime.md) | Egress de Realtime: el supervisor deja de recibir documentos enteros | 2026-11-14 | En curso | Código hecho, sin publicar. Audit log por franjas de 2 h, ventas de hoy en tramos chicos, avisos livianos en vez de filas completas, pestaña oculta suelta Realtime, alarma diaria e informe semanal. P-014 a P-017. |
| [CASO-007](CASO-007-presentaciones-multinivel-productos.md) | Presentaciones multinivel (1, 2 o 3 niveles) y rediseño del modal de productos | 2026-11-27 | Verificado | Soporte para 1, 2 o 3 presentaciones con nombres personalizables, modal unificado de 2 columnas con vista previa en Caja, venta/escaneo/lotes multinivel y E2E en desktop y móvil. |
| [CASO-008](CASO-008-modo-caja-compartida.md) | Modo «Caja compartida / Gaveta única» en Ajustes | 2026-11-27 | Verificado | Selector en Ajustes (`separate` por defecto vs `shared`), migración `023` con turnos compartidos atómicos, sync bidireccional de `cash` con deduplicación y pruebas multi-caja LAN reales. |
| [CASO-009](CASO-009-buscador-fotos-tres-capas-lan.md) | Buscador automático de fotos en 3 capas para LAN | 2026-11-28 | Verificado | Índice local ampliado a 1.143 fotos `.webp`, `/api/search-image` y `/api/image-proxy` en `lanServer.mjs`, clasificador con tildes/`ñ`, fallback web ligero sin Chromium y compresión WebP offline en Caja y Supervisor. |
| [CASO-010](CASO-010-correcciones-auditoria-flujos.md) | Correcciones de la auditoría de flujos | 2026-11-30 | Aplicado | Código de vinculación con límite de intentos, sesiones de dueño que vencen, pasaporte sin la huella del dueño, licencia atada al negocio, ventas sin espera con la Principal caída, respaldos diarios, stock negativo decidido por el servidor. ERR-018 a 026. |
| [CASO-011](CASO-011-carnet-y-anulacion-sin-conexion.md) | Carnet funcional y anular sin conexión | 2026-11-30 | Aplicado | Carnets en el servidor con reglas, reconocidos sin conexión; autorización con carnet o PIN que el servidor comprueba; cola de anulaciones; venta con sesión sin conexión. ERR-027 a 032. |
| [CASO-012](CASO-012-paquetes-de-rol.md) | Paquetes de rol al crear empleados | 2026-11-30 | Aplicado | El dueño crea variantes con nombre de un rol (permisos extra o quitados) y las elige al crear el empleado; el servidor aplica la misma regla al anular. ERR-033. |
| [CASO-013](CASO-013-mejora-documentacion-vibe-coders.md) | Mejora integral de documentación para vibe coders | 2026-12-03 | Verificado | `AGENT.md` liviano, Memoria Viva (`ESTADO-ACTUAL.md`), bitácora archivada y ordenada, plantilla `_PLANTILLA-CASO.md`, raíz limpia y `docs:check` reforzado. |
| [CASO-014](CASO-014-integridad-financiera-fase1.md) | Integridad financiera Fase 1 («Reloj Suizo») | 2026-12-03 | Verificado | Corrige 5 críticos de auditoría E2E: `withLock` sin re-ejecución, idempotencia de anulaciones LAN (`033`), egresos/remesas COP, desglose del Supervisor y vuelto Bs `ceil` / gaveta `$0`. ERR-036 a 040. |
| [CASO-015](CASO-015-integridad-financiera-fase2.md) | Integridad financiera Fase 2 (Precisión matemática y ganancia real) | 2026-12-03 | Verificado | Arregla `NaN` en `dinero.js`, descuentos decimales y `totalCop` con IVA, avances `qty > 1`/COP, ganancia USD inmune a cambio de tasa, Doble Precio, créditos manuales, `netProfitUsd`, ventas `$0,01` y `finally` en cobro. ERR-041 a 045. |
| [CASO-016](CASO-016-integridad-financiera-fase3.md) | Integridad financiera Fase 3 (Cartera, Proveedores, Aportes y Reportes) | 2026-12-03 | Verificado | Cartera reconstruida sumando movimientos, facturas pagadas con lock/`shiftId`, aportes con caja abierta, filtros de cierres/inicio/topProducts y `totalQty` sin stock negativo. ERR-046 a 050. |
| [CASO-017](CASO-017-integridad-financiera-fase4.md) | Integridad financiera Fase 4 (Blindaje LAN, Gaveta Compartida y Cola Offline) | 2026-12-03 | Verificado | Migración `034` anti-`NaN`/negativos, inmutabilidad de `supplier_movements`, cierre monotónico en gaveta compartida, `401` en `/lan/rpc/:fn` y limpieza de pares offline cancelados en cartera. ERR-051 a 054. |
| [CASO-018](CASO-018-rebrandeo-precios-al-dia.md) | Rebrandeo integral a «Precios al Día» y paleta Turquesa oficial | 2026-12-06 | Verificado | Marca única **Precios al Día** (*Actualizado donde vayas*), 10 íconos/logos turquesa `#01696f`, limpieza de azul `#2b59c3`, PDFs, tickets, Términos, `.exe` v2.3.2 y cero jerga LAN/Bodega. |
| [CASO-019](CASO-019-rendimiento-anual-victorias-rapidas.md) | Rendimiento sostenido a 1 año (5 victorias rápidas) | 2026-12-06 | Verificado | Numeración `O(1)` (`035`), índices + `cash_day_summary` acotado, `VACUUM ANALYZE` semanal, sin copia sombra/listener duplicado en cobro, respaldos `.json.gz` restaurables hasta 200 MB y Supervisor Web condicional (`003`). |
| [CASO-020](CASO-020-arranque-buscador-paginacion-reportes.md) | Arranque más liviano, buscador instantáneo y paginación en Reportes | 2026-12-06 | Verificado | Carga diferida de `html5-qrcode`, `jspdf` y `html2canvas`, buscador `WeakMap`, caché LRU de fotos (400), paginación en Cierres/Gastos/Compras, gráfico mensual >45 días y fin de respaldo duplicado IDB en LAN. |
| [CASO-021](CASO-021-super-buscador-hibrido-fotos.md) | Super-Buscador Híbrido de Fotos (Tiendas VE + Barcode + Cloudflare + Supervisor) | 2026-12-07 | Verificado | Motor único `imageSearchCore.mjs` con Farmatodo/Locatel/InstaMarket/TuttoFarma/OpenFoodFacts/DuckDuckGo/Bing, búsqueda por código de barras, reintento simplificado, `/api/search-image` en `worker.js`, `Auto-foto` activo en Supervisor móvil y Vista Compacta en Turquesa ≥44px. |
| [CASO-022](CASO-022-correcciones-android-pwa-pruebas.md) | Actualización Android, icono de Apple y pruebas de caja | 2026-12-16 | Aplicado | Reintento y aviso de errores en Android, icono web sin internet y recorridos independientes. |
| [CASO-023](CASO-023-paquetes-y-renovacion-soporte.md) | Paquetes comerciales y renovación de Servicio Técnico (1 año) | 2026-12-18 | Verificado | Planes Bodega/Comercial/Dueño Total, migración `012` aplicada, doble semáforo en Estación, renovación +1 año, puertas suaves de Nube/Supervisor/IA y candados amables en POS. |
| [CASO-024](CASO-024-equipos-empleados.md) | Equipos y empleados | 2026-12-19 | Aplicado | Resumen actualizado, turnos y protección de acciones. |

## Antes de la ley

Los trabajos anteriores al 2026-11-13 están en `docs/plans/` (planes), `docs/reports/` (informes), las auditorías en `docs/auditorias/` y varios `PLAN-*`/`REPORTE-*` de la raíz. No se reconstruyeron como casos.
