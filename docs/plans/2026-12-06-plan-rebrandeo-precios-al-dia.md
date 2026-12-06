# Plan de Rebrandeo y Simplicidad — Precios al Día

**Fecha:** 2026-12-06  
**Caso asociado:** [CASO-018](../casos/CASO-018-rebrandeo-precios-al-dia.md)  
**Filosofía interna de producto:** **«Más Fácil que la Libreta»** *(Regla de los 5 Minutos: cualquier comerciante debe poder cambiar la tasa, crear un producto, venderlo y entender su resumen diario en menos de 5 minutos).*

## En resumen

- Unificar la identidad del producto principal bajo un solo nombre: **Precios al Día** (*Actualizado donde vayas*), dejando atrás las etiquetas visibles *LAN*, *Nube* y *Bodega*.
- Estandarizar toda la paleta de marca al **Turquesa Petróleo `#01696f`** sobre **Crema Cálido `#fbfaf7`** y **Carbón Cálido `#2c2924`**, eliminando el azul heredado `#2b59c3` y respetando los colores operativos de caja (métodos de pago y gastos internos).
- Proteger la compatibilidad de datos, licencias y actualizaciones manteniendo intactos los identificadores internos (`name`, `appId`, `repo`, reglas de firewall y llaves `bodega_*`).

---

## Fases del plan

1. **Fase 1 — Marca «Precios al Día» y Turquesa `#01696f` (ejecutada en `CASO-018`):**
   - Copiar los 10 íconos y logos turquesa oficiales a `public/` y unificar `NubeLogo.jsx`.
   - Reemplazar todos los azules de marca `#2b59c3` / `#6ea8ff` / `#4f86f7` / `#1d3d86` por Turquesa `#01696f` y fondo crema `#fbfaf7` en `index.html`, `vite.config.js`, `brand.js`, `brand.css`, `forceLightTheme.js`, `NubeSplash.jsx`, `NubeOwnerAuth.jsx`, `NubeTeamUI.jsx`, `LanUpdateBanner.jsx`, `SaleSuccessOverlay.jsx` y `RolePacksEditor.jsx`.
   - Actualizar nombres visibles en web, PWA, `.exe` (`desktop/package.json` y `desktop/main.js` con refresco de auto-inicio), WhatsApp de licencias, Términos legales (`TermsOverlay.jsx` y `TERMINOS_Y_CONDICIONES.md`), PDFs de cierre/compras/proveedores, tickets (`Mi Negocio`) y `wrangler.jsonc` (`preciosaldia-app`).
2. **Fase 2 — Lenguaje «Cero Jerga» (ejecutada en `CASO-018`):**
   - Sustituir menciones visibles de *Servidor LAN / Modo LAN / la bodega* por **Caja Principal**, **Caja conectada** y **tu negocio**, actualizando las pruebas de UI correspondientes.
3. **Fase 3 — Experiencia «Primeros 5 Minutos» (próximo caso aparte, sin tocar reglas matemáticas de caja):**
   - Simplificar la entrada de primer producto (Nombre + Precio `$` arriba), mantener la tasa a 1 toque y validar con 5 usuarios nuevos cronómetro en mano.
4. **Fase 4 — Dominios Cloudflare (`www.preciosaldia.com` y `app.preciosaldia.com`):**
   - Una vez respaldado el único cliente activo en `www.preciosaldia.com`, publicar vitrina en `www.` y acceso web en `app.` manteniendo redirección temporal desde `workers.dev`.
