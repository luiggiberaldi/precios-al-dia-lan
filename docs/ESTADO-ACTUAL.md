# Memoria Viva — Cómo funciona Precios al Día hoy

**Última actualización:** 2026-12-13 · **Versión actual:** `v2.3.45` · **Ficha técnica completa:** [FICHA-TECNICA.md](sistema/FICHA-TECNICA.md) · **Diagramas de flujo:** [FLUJOS-DEL-SISTEMA.md](sistema/FLUJOS-DEL-SISTEMA.md) · **Manual por pantallas:** [INICIO.md](sistema/INICIO.md)

## En resumen

- Este documento es la **foto real del sistema hoy** en 2 páginas, en español sencillo. Sirve para que tú y cualquier IA sepan cómo funciona **Precios al Día LAN** sin tener que leer decenas de casos viejos ni toda la bitácora.
- **Regla de oro:** cada vez que un cambio modifique una regla importante del negocio, se actualizan 2–3 líneas aquí en el mismo cambio.

---

## 1. Caja, Ventas y Cobro (`CASO-003`, `CASO-004`, `CASO-011`)

- **Monedas y cálculo:** el dinero se guarda en **USD** y los bolívares (`Bs`) se calculan con la tasa vigente (también soporta `COP`, con egresos, remesas y pagos COP cuadrando por monto físico exacto). Todos los cálculos pasan por un único motor financiero para evitar descuadres por redondeo (`CASO-014`).
- **Pantalla de Venta:** fichas uniformes, buscador de 2 modos, cesta compacta con botón *"Vaciar"*, atajo de más vendidos y hora de la tasa visible; los artículos se ordenan igual en todos los equipos (velocidad real de ventas + clics recientes + desempate alfabético A–Z).
- **Cobro rápido:** resumen único, botón `COBRAR` (`F9`) junto al total, botones de completar con monto exacto y botón limpiar (`✕`), vueltos sugeridos de un toque sin ofrecer `Todo en $` con centavos, confirmación inteligente de vuelto (directo en 1 toque con fondo suficiente `< $20`; confirma ante alertas de gaveta, reparto manual o vuelto alto), soporte de Biopago, referencia de pago, atajos (`F9` / `F10`) y teclado táctil.
- **Correlativo único por caja (`ERR-035`):** historial, recibo en pantalla y tickets impresos muestran un único código legible por caja (`C1-00035`, `C2-00012`), y el servidor evita choques de numeración aunque una caja sea expulsada y reconectada con la misma letra.
- **Sin internet:** la caja sigue vendiendo y también puede **anular ventas sin conexión** (se encolan y se sincronizan al volver la red).
- **Preparación fiscal SENIAT (Fase 1, opcional):** *Ajustes › Mi Negocio* incluye **Domicilio Fiscal** (sincronizado entre cajas LAN), *Clientes* y Caja soportan prefijos de **C.I./RIF (`V / J / E / G / P`)** y **correo opcional**, *Ajustes › Ventas* suma **IGTF (3%) opcional** (apagado de fábrica, solo sobre pagos en divisas con techo en la venta), los tickets con impuestos muestran **hora con segundos y Tasa BCV**, y *Reportes* exporta el **Libro de Ventas (CSV)** para contadores preservando ventas anuladas en cero.

## 2. Inventario, Presentaciones Multinivel y Fotos (`CASO-007`, `CASO-009`)

- **Presentaciones multinivel:** cada producto soporta **1, 2 o 3 niveles** con nombres personalizables (ej. bulto, paquete, unidad), además de venta a granel (peso). El escaneo, los lotes y la vista previa en Caja respetan estos niveles.
- **Orden uniforme entre equipos:** *Inventario* arranca en **Nombre (A–Z)** por defecto, recuerda la preferencia elegida por equipo y ofrece **Últimos modificados** y **Más nuevos** (registrando `updatedAt` en creaciones, ediciones, ajustes manuales y cambios de precio en lote).
- **Kardex y Movimientos de inventario:** cada tarjeta de Inventario incluye su historial individual (solo lectura) y motivos rápidos al ajustar stock; además, la barra superior de Inventario incluye el botón **Movimientos**, que abre una ventana separada para auditar todos los productos por fecha, motivo o empleado y exportar el reporte a **PDF** (todo conectado bajo demanda al libro inmutable `stock_movements`, con respaldo local sin conexión).
- **Super-Buscador Híbrido de fotos (`CASO-009`, `CASO-021`):** catálogo local ampliado a **1.266 fotos `.webp`** en 0 s sin internet (incluyendo todos los productos más vendidos de Venezuela) + tiendas venezolanas en vivo (**Farmatodo, Locatel, InstaMarket, TuttoFarma**), búsqueda por código de barras, reintento simplificado con tolerancia a errores de tipeo y respaldo web (DuckDuckGo + Bing) tanto en PC (`lanServer.mjs`) como en Web/Cloudflare (`worker.js` y `worker.lan-web.js`), activo en Caja (incluso al crear producto en Vista Compacta) y en el Supervisor móvil con botón **«Buscar más en internet»**.
- **Etiquetas de precio de 1 toque:** `generarEtiquetas` imprime directo en silencio vía `printHtmlSmart` (mismo motor térmico 58/80mm que el ticket de venta, sin abrir el diálogo de impresora de Windows).
- **Carga rápida por Foto de factura (IA Groq Vision) y Excel/CSV:** desde *Inventario › Herramientas* se puede subir una foto de factura (leída vía `/api/parse-invoice` en Cloudflare con rotación de `GROQ_KEYS` y `Llama 4 Scout`) o un archivo Excel/CSV (100% sin internet), con pantalla de revisión humana, cruce automático (*Reponer* vs *Nuevo*), auto-foto venezolana en 0 s y registro opcional de la factura en *Proveedores*.

## 3. Apertura, Cierre y Caja Compartida (`CASO-002`, `CASO-008`)

- **Sin aperturas duplicadas:** el sistema impide abrir dos cajas a la vez y toma el fondo real de la gaveta en cada cobro, con avisos claros de vuelto en Bs.
- **Modo Caja Compartida / Gaveta Única:** en *Ajustes* el dueño elige entre cajas con gaveta separada (`separate`, por defecto) o **gaveta única compartida (`shared`)** entre varias cajas LAN con turnos atómicos, cierre monotónico ante movimientos rezagados, freno de seguridad si faltan ventas por subir o no hay conexión con la Caja Principal, y sincronización bidireccional (`CASO-008`, `CASO-017`).

## 4. Gestión: Clientes, Proveedores y Nómina (`CASO-005`)

- **Clientes:** lleva fiados, abonos y saldo a favor.
- **Nómina simple (solo Administrador):** dentro de *Gestión* permite registrar adelantos, pagos, bonos, descuentos y mercancía que se lleva el empleado, cuadrando automáticamente en el cierre diario. Los gastos internos tienen candado.

## 5. Red Local (LAN), Modo Supervisor y Nube (`CASO-006`, `CASO-010`)

- **Arquitectura LAN + Offline-First:** una PC actúa como **Caja Principal** (servidor local con base **PGlite / PostgreSQL embebido**) y las cajas secundarias se conectan por WiFi del local. Si cae la Principal o internet, las cajas siguen vendiendo sin congelarse. Al arrancar, si un corte eléctrico daña la base local, la Caja Principal aparta la carpeta dañada y restaura automáticamente el último respaldo `.json.gz`; además *Equipos y empleados* muestra el semáforo en vivo de cajas conectadas y avisa si el reloj de una PC difiere más de 10 min.
- **Protección contra mezcla de inventarios al vincular cajas:** si una PC trae productos o datos locales guardados de antes y se conecta por primera vez o cambia de Caja Principal, el sistema detiene la sincronización y muestra una confirmación para elegir entre **Usar solo lo de la Caja Principal** (recomendado, limpia los datos viejos de esa PC) o **Fusionar ambos inventarios**; en el uso diario normal no pregunta nada.
- **Modo Supervisor / Consulta:** el dueño ve ventas, inventario y caja desde su celular o PC con 5 pestañas móviles directas (*Resumen, Compras, Productos, Clientes, Control*), vista *Hoy* en 3 capas progresivas, lista inteligente **Compras** en 1 toque (solo cuánto queda, en cuántos días se acaba, marcar como comprado y envío por WhatsApp), lenguaje de mostrador venezolano, acciones peligrosas protegidas y sincronización WiFi instantánea.
- **Web Supervisor PWA en Cloudflare:** instalable con QR de 1 toque, recarga automática cuando sale una versión nueva y **alertas Web Push reales con la app cerrada** (Android Chrome e iOS Safari 16.4+ vía `src/sw.js`, VAPID en `worker.lan-web.js` y `supabase/lan/004_supervisor_push.sql`) para conteos enviados, anulaciones, cierres de caja y agotados, con botón de prueba e interruptores en *Control*.
- **Ahorro de datos en la nube (Egress):** los avisos en vivo viajan livianos en lugar de enviar documentos completos, las pestañas ocultas sueltan la conexión en vivo, y el Puente Supervisor evita re-subir fotos idénticas y usa consulta condicional (`lan_supervisor_get_snapshot_if_changed`, `CASO-019`).
- **Rendimiento a 1 año (`CASO-019`):** el correlativo de ventas en Caja Principal es `O(1)` (`caja_letter_counters`), `cash_day_summary` filtra por rango de fecha indexado y PGlite corre limpieza semanal automática (`VACUUM ANALYZE`).

## 6. Seguridad, Carnets y Paquetes de Rol (`CASO-010`, `CASO-011`, `CASO-012`)

- **Vinculación segura:** el código de vinculación LAN tiene límite de intentos, las sesiones del dueño vencen automáticamente y el pasaporte sin conexión no expone la huella del dueño/administrador.
- **Carnets y permisos de 3 estados (`Libre` · `Con Carnet/PIN` · `Oculto`):** los empleados pueden usar carnet o PIN reconocidos incluso sin conexión; el servidor valida las reglas al sincronizar. Las 9 acciones operativas de mostrador (*Quitar de cesta, Anular, Descuentos, Venta Libre, Avance de efectivo, Mercancía al personal, Gastos/retiros, Fiado y Tasa manual*) se configuran en 3 estados y piden el carnet/PIN **al confirmar**, mostrando al encargado el monto y concepto exactos antes de aprobar.
- **Visibilidad de cantidades y Conteo Ciego blindado:** el permiso **Ver cantidades de mercancía** (`inventory.view_stock`, activo de fábrica para no sorprender a negocios existentes, apagable en 1 toque por puesto) y el candado automático de **Conteo Ciego** ocultan existencias exactas, alertas de agotado/bajo y Movimientos en Inventario, Caja, buscador e Inicio. Al aprobar conteos con tienda abierta, el sistema aplica solo la **diferencia (`delta`)** sobre la existencia actual y avisa si hubo ventas entre el conteo y la aprobación.
- **Paquetes de rol:** el dueño puede crear variantes de un rol (sumando o quitando permisos puntuales) y asignarlas al crear empleados.

## 7. Licencias, Respaldos y Despliegue

- **Licencias:** atadas al negocio/servidor y validadas contra la Estación Maestra (Supabase) o vía token `.pdalic` firmado con RSA-SHA256. Al restaurar un respaldo LAN, la licencia solo se restaura como activa si trae su token RSA válido (evitando edición manual de `.json.gz`); además, tanto la Caja Principal como el cliente mantienen una marca de agua temporal (*High-Water Mark*, tolerancia 15 min) reforzada con la hora oficial del servidor (`serverNowMs`) y un **latido silencioso cada 30 min** (`licenseHeartbeat.mjs`) contra `/api/license/latest` en la Estación para aplicar suspensiones, reactivaciones y renovaciones automáticas cuando hay internet (sin bloquear jamás sin conexión), más botón **«Comprobar licencia en línea»** en *Ajustes › Licencia* y pantalla de bloqueo.
- **Respaldos y paso de datos:** copias locales comprimidas cada 30 min en disco (`.json.gz`, restaurables hasta 200 MB), **copia automática diaria en Cloudflare R2** (`preciosaldia-backups`, 1 vez/día, deduplicada por SHA-256, 7 días rotativos, sin contraseñas ni PIN, con panel **Respaldos** en la Estación de Licencias para entregar por código 24 h, archivo `.json.gz` o WhatsApp), y modal híbrido en *Ajustes › Sistema* que permite elegir bloques (Inventario con o sin cantidades, Clientes, Ventas y Configuración) y entregar o recibir **por código temporal de 8 caracteres válido 24 h** o **por archivo `.json.gz` / `.json`** sin internet, con *Reiniciar la cuenta* separado en la Zona de peligro.
- **Publicación actual:** Web / PWA en **Cloudflare** (`wrangler.jsonc` como `preciosaldia-app` y `wrangler.lan-web.jsonc`), escritorio en `desktop/` (`Precios-al-Dia-Setup`) y Android vía Capacitor. Marca oficial unificada: **Precios al Día** (*Actualizado donde vayas*, Turquesa `#01696f` + Crema `#fbfaf7`, `CASO-018`). Gestor de paquetes oficial: **`bun`**.
