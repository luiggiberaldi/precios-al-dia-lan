# CASO-018 — Rebrandeo integral a «Precios al Día» y paleta Turquesa oficial

**Fecha:** 2026-12-06  
**Estado:** Verificado

## En resumen

- **Qué se hizo:** se unificó toda la identidad visible de la aplicación, la PWA, el instalador `.exe` de Windows, los reportes PDF, los tickets, los mensajes de WhatsApp y los Términos Legales bajo la marca única **Precios al Día** (*Actualizado donde vayas*) y el color oficial **Turquesa Petróleo `#01696f`** sobre **Crema Cálido `#fbfaf7`**.
- **Qué significa para el negocio:** el sistema deja atrás las etiquetas mezcladas (*LAN*, *Nube*, *Bodega*) y el azul heredado `#2b59c3`, presentándose como un único producto comercial profesional listo para cualquier rubro (bodega, minimarket, licorería, ferretería) sin perder compatibilidad con datos, licencias ni actualizaciones.
- **Estado y siguiente paso:** Fases 1 y 2 del [Plan de Rebrandeo](../plans/2026-12-06-plan-rebrandeo-precios-al-dia.md) aplicadas y verificadas con pruebas, `lint`, `build` y `docs:check`. Queda pendiente probar la instalación del `.exe` nuevo encima del anterior en Windows real (`no verificado`).

---

## 1. Qué pidió el dueño y qué cambió para el negocio

- **Identidad visual unificada:** se copiaron los 10 íconos y logos oficiales en turquesa a `public/`, se eliminó el sobreescrito azul `#2b59c3` de toda la interfaz (incluyendo barra móvil, splash de inicio, pantalla de acceso, avisos de actualización, casillas y animación de venta exitosa).
- **Nombre único y cero jerga:** web, PWA instalada, ventana y bandeja de Windows, instalador (`Precios-al-Dia-Setup-2.3.2.exe`), reportes PDF de cierre/compras/proveedores, tickets (`Mi Negocio` por defecto), mensajes de licencia por WhatsApp y Términos Legales ahora hablan como **Precios al Día** y usan lenguaje de comercio (*Caja Principal*, *Caja conectada*, *tu negocio*).
- **Seguridad de publicación:** se renombró el objetivo de `wrangler.jsonc` a `preciosaldia-app` para evitar pisar el proyecto clásico de Bodega en Cloudflare.

## 2. Qué NO cambió

- **Datos y licencias intactos:** no se tocaron `name` (`preciosaldia-lan-desktop`), `appId` (`com.preciosaldia.lan`), `repo`, reglas de firewall ni las llaves internas de almacenamiento (`bodega_*`).
- **Colores operativos de caja intactos:** se preservaron los colores funcionales que distinguen métodos de pago (ej. Pago Móvil vs efectivo) y Gastos Internos.
- **Lógica financiera:** no se tocó ninguna regla de cálculo, cobro, apertura ni cierre.

## 3. Verificación y respaldo

- **Pruebas:**
  - Pruebas dirigidas (`lanUiFlujos.test.jsx`, `nubeTeamScreens.test.jsx`, `storageServiceNube.test.js`, `settingsTabSistemaCloudBackup.test.jsx`): **32/32 pasaron**.
  - `bun run lint`: **0 errores**.
  - `bun run build`: **en verde** (PWA generada con 54 entradas en caché, versión `2.3.2`).
  - `bun run docs:check`: verificado al cierre.
  - Instalación real del `.exe` v2.3.2 encima del anterior en Windows y captura visual en pantalla: **no verificado** (pendiente de prueba en equipo real).
- **Respaldo previo:** No aplica (no se modificó ninguna base de datos ni tabla en este caso).
- **Errores relacionados:** Ninguno.

---

## 4. Detalle técnico (referencia para la IA)

- **Íconos (`public/`):** `favicon.ico`, `logo.png`, `logodark.png`, `pwa-144x144.png`, `pwa-192x192.png`, `pwa-512x512.png`, `pwa-maskable-192.png`, `pwa-maskable-512.png`, `apple-touch-icon.png`, `apple-touch-icon-180x180.png`.
- **Marca y colores:** `index.html`, `vite.config.js`, `capacitor.config.json`, `wrangler.jsonc`, `src/nube/brand.js`, `src/nube/brand.css`, `src/nube/forceLightTheme.js`, `src/nube/NubeLogo.jsx`, `src/nube/NubeSplash.jsx`, `src/nube/NubeOwnerAuth.jsx`, `src/nube/NubeTeamUI.jsx`, `src/lan/LanUpdateBanner.jsx`, `src/components/Sales/SaleSuccessOverlay.jsx`, `src/components/Settings/RolePacksEditor.jsx`.
- **Escritorio (`.exe`):** `desktop/package.json` (`v2.3.2`, `productName`, `shortcutName`, `artifactName`), `desktop/main.js` (título, bandeja, fondo `#fbfaf7`, refresco de `applyAutoStartSetting` al arrancar si `autoStart === true`).
- **Textos, PDFs y Términos:** `src/App.jsx`, `src/components/security/PremiumGuard.jsx`, `src/components/Settings/tabs/SettingsTabLicencia.jsx`, `src/app/SideNav.jsx`, `src/lan/LanPairingModal.jsx`, `src/lan/lanClient.js`, `src/nube/NubeGate.jsx`, `src/nube/NubeScreens.jsx`, `src/components/Customers/CasheaRemittanceModal.jsx`, `src/components/Payroll/PayrollSettingsCard.jsx`, `src/components/TermsOverlay.jsx`, `TERMINOS_Y_CONDICIONES.md`, `src/utils/dailyCloseGenerator.js`, `src/utils/purchasesReportGenerator.js`, `src/utils/supplierReportGenerator.js`, `src/utils/supplierReportRange.js`, `src/utils/ticketGenerator.js`.
- **Pruebas actualizadas:** `tests/nube/nubeTeamScreens.test.jsx`, `tests/lan/lanUiFlujos.test.jsx`.
