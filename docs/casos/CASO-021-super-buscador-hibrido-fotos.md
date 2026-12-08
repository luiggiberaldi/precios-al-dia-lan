# CASO-021 — Super-Buscador Híbrido de Fotos (Tiendas VE + Código de Barras + Cloudflare + Supervisor)

**Fecha:** 2026-12-07
**Estado:** Verificado

## En resumen

- Se reemplazó el buscador de fotos por un motor único (`imageSearchCore.mjs`) que suma tiendas venezolanas rápidas (**Farmatodo, Locatel, InstaMarket, TuttoFarma**), código de barras, reintento simplificado y respaldo web (**DuckDuckGo + Bing**) sin agregar Chromium ni peso al instalador.
- Se activó la búsqueda en internet en la versión Web/Cloudflare (`worker.js`), se encendió `Auto-foto` en el Supervisor del celular y se puso visible desde el inicio al crear productos nuevos con botones cómodos en Turquesa (`≥44px`).

## Qué pidió el dueño

Tras auditar `Auto-foto` frente al mercado y revisar su herramienta `buscador-fotos-super`, aprobó implementar las Fases 1 y 2 completas del Super-Buscador Híbrido: buscar mejor en internet (tiendas venezolanas rápidas y código de barras sin navegador pesado), activar la búsqueda web en Cloudflare y en el Supervisor del celular, y pulir la experiencia móvil en Caja.

## Qué se hizo

1. **Motor único compartido sin duplicación ([desktop/server/imageSearchCore.mjs](../../desktop/server/imageSearchCore.mjs), [desktop/server/imageSearchEngine.mjs](../../desktop/server/imageSearchEngine.mjs), [src/utils/productImageMatcher.js](../../src/utils/productImageMatcher.js)):**
   - Se unificó el diccionario venezolano y la puntuación en un solo archivo puro sin dependencias de Node (usable por Electron LAN, Cloudflare Worker y navegador).
   - Se agregó tolerancia suave a errores de tipeo (`levenshteinDistance`), reintento automático simplificado (`generateSimplifiedQuery`, que quita medidas y palabras como *retornable* o *bulto*) y puntuación flexible para tiendas web.
   - Se sumaron las fuentes venezolanas livianas probadas en vivo (**Farmatodo VE**, **Locatel VE**, **TuttoFarma VE**, junto a **InstaMarket VE** y **OpenFoodFacts**), búsqueda directa por **código de barras** y respaldo web **DuckDuckGo + Bing**.
   - Se añadió soporte de `?barcode=...` y `?forceWeb=1` en [desktop/server/lanServer.mjs](../../desktop/server/lanServer.mjs), [api/search-image.js](../../api/search-image.js) y [src/services/productImageSearchService.js](../../src/services/productImageSearchService.js).
2. **Búsqueda en internet activa en la versión Web/PWA ([worker.js](../../worker.js)):**
   - Se agregaron `/api/search-image` (cargando también `catalog.json` desde `env.ASSETS`) y `/api/image-proxy` (con bloqueo anti-SSRF y cabeceras de seguridad) al Cloudflare Worker.
3. **Mejoras de pantalla en Caja y Supervisor móvil ([AutoPhotoGallery.jsx](../../src/components/Products/form/AutoPhotoGallery.jsx), [ProductIdentitySection.jsx](../../src/components/Products/form/ProductIdentitySection.jsx), [ProductFormQuick.jsx](../../src/components/Products/ProductFormQuick.jsx), [ProductFormModal.jsx](../../src/components/Products/ProductFormModal.jsx), [RemoteProductFormModal.jsx](../../src/components/Monitor/RemoteProductFormModal.jsx), [SupervisorLanProductModal.jsx](../../src/nube/supervisor/SupervisorLanProductModal.jsx)):**
   - `Auto-foto` quedó activo en el Supervisor del celular (antes estaba apagado en `null`).
   - `Auto-foto` ahora es visible desde el primer segundo al crear un producto nuevo en la Vista Compacta (sin abrir *Más opciones*).
   - Botones en color Turquesa oficial (`#01696f`) y mínimo `44px` para usar con una mano, mini buscador dentro de la galería para probar otras palabras sin cambiar el nombre del producto, botón **«Buscar más en internet»**, estado *«Guardando»* anti doble toque y avisos honestos sin internet o ante miniaturas caídas.

## Qué no cambió

- No se tocaron precios, cálculos financieros, stock, cierres de caja ni migraciones SQL.
- No se agregó `Puppeteer` ni `sharp`: el instalador mantiene el mismo peso liviano y la compresión a `.webp` (~20 KB) sigue ocurriendo en el navegador.

## Pruebas

- `tests/lan/lanProductImageSearch.test.js`: 12/12 pruebas pasando (incluye Levenshtein, consulta simplificada, código de barras en Farmatodo y `forceWeb=1`).
- `tests/imageFallback.test.js`: 6/6 pruebas pasando.
- `bun run lint`: 0 errores.
- `bun run build`: compilación de producción (`dist/` + PWA) exitosa.
- `bun run docs:check`: verificación de documentación ejecutada al cierre.
- Nota: no se probó aún un despliegue vivo en Cloudflare (`wrangler deploy`) ni clics manuales en celular real (*"no verificado"* en producción).

## Errores

Sin fichas nuevas en `ERRORES.md`.
